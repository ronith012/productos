import { randomUUID } from 'node:crypto'
import { readFile, writeFile, stat, readdir } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { join, relative, basename, extname } from 'node:path'
import { app } from 'electron'
import AdmZip from 'adm-zip'
import { WorkspaceDb } from './db'
import { extractAndChunk, isSupported, classifyType } from './indexer'
import { DEFAULT_PROVIDER_ID, getProvider, isKnownProvider, listProviders } from './ai'
import { buildArtifactPrompt, buildChatPrompt, listArtifactTypes, type EvidenceItem } from './ai/prompts'
import { clearApiKey, encryptionAvailable, getApiKey, hasApiKey, setApiKey } from './secrets'
import type {
  AddSourcesResult,
  ArtifactRecord,
  ArtifactTypeInfo,
  AskResult,
  GenerateArtifactResult,
  ProviderInfo,
  ProviderStatus,
  RescanSummary,
  SaveArtifactInput,
  SearchResultItem,
  SourceRecord,
  WorkspaceInfo
} from '@shared/ipc'

const METADATA_FILE = 'product-ide.json'
const SOURCES_FILE = 'sources.json'
const RECENT_WORKSPACES_FILE = 'recent-workspaces.json'
const APP_SETTINGS_FILE = 'app-settings.json'

interface AppSettings {
  selectedProviderId?: string
  // Keyed by provider id, not global: switching providers must never carry
  // one provider's model string over to another (same isolation principle
  // as per-provider API keys in secrets.ts).
  selectedModels?: Record<string, string>
}

// Never walk into these when a user drags in a whole folder; MVP requirement
// is "do not crawl the whole disk."
const EXCLUDED_DIR_NAMES = new Set(['node_modules', '.git', '.product-ide', 'dist', 'out', 'build', '.DS_Store'])

interface WorkspaceMetadata {
  schemaVersion: 1
  name: string
  createdAt: string
}

interface SourcesManifestEntry {
  path: string
  excluded?: boolean
}

export class Workspace {
  readonly dir: string
  private readonly db: WorkspaceDb
  private metadata: WorkspaceMetadata

  private constructor(dir: string, metadata: WorkspaceMetadata, db: WorkspaceDb) {
    this.dir = dir
    this.metadata = metadata
    this.db = db
  }

  static async create(dir: string): Promise<Workspace> {
    mkdirSync(dir, { recursive: true })
    const metadataPath = join(dir, METADATA_FILE)
    if (existsSync(metadataPath)) {
      return Workspace.open(dir)
    }
    const metadata: WorkspaceMetadata = {
      schemaVersion: 1,
      name: basename(dir),
      createdAt: new Date().toISOString()
    }
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8')
    const sourcesManifestPath = join(dir, SOURCES_FILE)
    if (!existsSync(sourcesManifestPath)) {
      await writeFile(sourcesManifestPath, JSON.stringify({ sources: [] }, null, 2), 'utf-8')
    }
    const db = new WorkspaceDb(dir)
    await rememberRecentWorkspace(dir)
    return new Workspace(dir, metadata, db)
  }

  static async open(dir: string): Promise<Workspace> {
    const metadataPath = join(dir, METADATA_FILE)
    if (!existsSync(metadataPath)) {
      return Workspace.create(dir)
    }
    const metadata = JSON.parse(await readFile(metadataPath, 'utf-8')) as WorkspaceMetadata
    const db = new WorkspaceDb(dir)
    const workspace = new Workspace(dir, metadata, db)
    // .product-ide/ is documented as disposable and rebuildable (PRIVACY.md):
    // if it's missing or was just freshly created — deleted by the user, or
    // this workspace was restored from an export that deliberately excludes
    // the cache — re-populate it from sources.json rather than silently
    // showing an empty source list for files that are still on disk.
    if (db.listSources().length === 0) {
      await workspace.rebuildIndexFromManifest()
    }
    await rememberRecentWorkspace(dir)
    return workspace
  }

  // Extracts a previously exported archive into a fresh directory and opens
  // it. Refuses to extract into a directory that already looks like a
  // workspace (has product-ide.json) or already has files in it, so a
  // restore can never silently overwrite an existing workspace or clutter a
  // folder the user didn't intend to use for this.
  static async importFromArchive(archivePath: string, destinationDir: string): Promise<Workspace> {
    if (existsSync(join(destinationDir, METADATA_FILE))) {
      throw new Error('That folder already contains a ProductOS workspace.')
    }
    mkdirSync(destinationDir, { recursive: true })
    const existingEntries = await readdir(destinationDir)
    if (existingEntries.length > 0) {
      throw new Error('Choose an empty folder to restore into.')
    }
    const zip = new AdmZip(archivePath)
    zip.extractAllTo(destinationDir, false)
    return Workspace.open(destinationDir)
  }

  // Exports workspace metadata, the source manifest, and saved artifacts —
  // never the referenced source files themselves (they live outside the
  // workspace and are the user's own data elsewhere) and never
  // .product-ide/ (disposable cache; rebuilt on next open via
  // rebuildIndexFromManifest). See decisions/0006-backup-export.md.
  async exportToArchive(destinationZipPath: string): Promise<void> {
    const zip = new AdmZip()
    zip.addLocalFile(join(this.dir, METADATA_FILE))
    const sourcesManifestPath = join(this.dir, SOURCES_FILE)
    if (existsSync(sourcesManifestPath)) zip.addLocalFile(sourcesManifestPath)
    const artifactsDir = join(this.dir, 'artifacts')
    if (existsSync(artifactsDir)) zip.addLocalFolder(artifactsDir, 'artifacts')
    zip.addFile(
      'export-manifest.json',
      Buffer.from(
        JSON.stringify(
          { schemaVersion: 1, exportedAt: new Date().toISOString(), workspaceName: this.metadata.name },
          null,
          2
        )
      )
    )
    zip.writeZip(destinationZipPath)
  }

  // Re-indexes every path recorded in sources.json. Safe to call on a
  // workspace with an already-populated index (addSources reconciles by
  // path), but its real job is recovering from an empty index: after
  // deleting .product-ide/, or after importFromArchive restores workspace
  // metadata without the (deliberately excluded) index.
  async rebuildIndexFromManifest(): Promise<void> {
    const manifestPath = join(this.dir, SOURCES_FILE)
    if (!existsSync(manifestPath)) return
    let entries: SourcesManifestEntry[]
    try {
      entries = (JSON.parse(await readFile(manifestPath, 'utf-8')) as { sources?: SourcesManifestEntry[] })
        .sources ?? []
    } catch {
      return
    }
    const paths = entries.filter((e) => !e.excluded).map((e) => e.path)
    if (paths.length === 0) return
    await this.addSources(paths)
  }

  info(): WorkspaceInfo {
    return { path: this.dir, name: this.metadata.name, createdAt: this.metadata.createdAt }
  }

  close(): void {
    this.db.close()
  }

  async addSources(paths: string[]): Promise<AddSourcesResult> {
    const filePaths = await expandToFiles(paths)
    const sources: SourceRecord[] = []
    const skipped: { path: string; reason: string }[] = []

    for (const filePath of filePaths) {
      try {
        const record = await this.indexOneFile(filePath)
        if (record.status === 'unsupported') {
          skipped.push({ path: filePath, reason: `Unsupported file type: ${extname(filePath) || 'no extension'}` })
        }
        sources.push(record)
      } catch (err) {
        skipped.push({ path: filePath, reason: err instanceof Error ? err.message : String(err) })
      }
    }

    await this.persistSourcesManifest()
    return { sources, skipped }
  }

  async listSources(): Promise<SourceRecord[]> {
    return this.db.listSources().map((row) => ({
      id: row.id,
      path: row.path,
      relativePath: row.relative_path,
      type: row.type,
      modifiedTime: row.modified_time,
      status: row.status as SourceRecord['status'],
      lastIndexedTime: row.last_indexed_time,
      chunkCount: this.db.countChunks(row.id),
      error: row.error
    }))
  }

  async removeSource(sourceId: string): Promise<void> {
    this.db.deleteSource(sourceId)
    await this.persistSourcesManifest()
  }

  async rescan(): Promise<RescanSummary> {
    const summary: RescanSummary = { added: 0, updated: 0, removed: 0, errored: 0 }
    const existing = this.db.listSources()

    for (const row of existing) {
      if (!existsSync(row.path)) {
        this.db.deleteSource(row.id)
        summary.removed++
        continue
      }
      const stats = await stat(row.path)
      const mtime = Math.floor(stats.mtimeMs)
      if (mtime !== row.modified_time) {
        try {
          await this.indexOneFile(row.path)
          summary.updated++
        } catch (err) {
          summary.errored++
        }
      }
    }

    await this.persistSourcesManifest()
    return summary
  }

  async search(query: string, limit = 20): Promise<SearchResultItem[]> {
    const rows = this.db.search(query, limit)
    return rows.map((row) => ({
      chunkId: row.chunk_id,
      sourceId: row.source_id,
      sourcePath: row.path,
      relativePath: row.relative_path,
      location: row.location,
      snippet: row.text.slice(0, 400),
      score: row.score
    }))
  }

  // `chunkIds` are exactly the excerpts the user saw in their local search
  // preview before clicking "Ask" — the network call can never include
  // evidence the user did not already inspect.
  async ask(question: string, chunkIds: string[]): Promise<AskResult> {
    const provider = getProvider(await getSelectedProviderId())
    const apiKey = await getApiKey(provider.id)
    if (!apiKey) throw new Error(`No API key configured for ${provider.displayName}.`)

    const model = await getSelectedModelId(provider.id)
    const evidence = this.loadEvidence(chunkIds)
    const { system, userMessage } = buildChatPrompt(question, evidence)
    const { text } = await provider.complete({
      apiKey,
      model,
      system,
      messages: [{ role: 'user', content: userMessage }]
    })

    return {
      answer: text,
      citations: evidence.map((e) => ({ n: e.n, chunkId: e.chunkId, relativePath: e.relativePath, location: e.location })),
      coverage: evidence.length > 0 ? 'grounded' : 'none',
      providerId: provider.id,
      model
    }
  }

  listArtifactTypes(): ArtifactTypeInfo[] {
    return listArtifactTypes()
  }

  async generateArtifact(type: string, topic: string, chunkIds: string[]): Promise<GenerateArtifactResult> {
    const provider = getProvider(await getSelectedProviderId())
    const apiKey = await getApiKey(provider.id)
    if (!apiKey) throw new Error(`No API key configured for ${provider.displayName}.`)

    const evidence = this.loadEvidence(chunkIds)
    const { system, userMessage } = buildArtifactPrompt(type, topic, evidence)
    const { text } = await provider.complete({
      apiKey,
      model: await getSelectedModelId(provider.id),
      system,
      messages: [{ role: 'user', content: userMessage }],
      maxTokens: 2048
    })

    return {
      content: text,
      citations: evidence.map((e) => ({ n: e.n, chunkId: e.chunkId, relativePath: e.relativePath, location: e.location })),
      coverage: evidence.length > 0 ? 'grounded' : 'none'
    }
  }

  async saveArtifact(input: SaveArtifactInput): Promise<ArtifactRecord> {
    const artifactsDir = join(this.dir, 'artifacts')
    mkdirSync(artifactsDir, { recursive: true })

    const id = randomUUID()
    const slug = input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 60) || 'artifact'
    const filename = `${slug}-${id.slice(0, 8)}.md`
    const path = join(artifactsDir, filename)
    const createdAt = new Date().toISOString()

    const frontmatter = [
      '---',
      `title: ${JSON.stringify(input.title)}`,
      `type: ${JSON.stringify(input.type)}`,
      `createdAt: ${JSON.stringify(createdAt)}`,
      input.prompt ? `prompt: ${JSON.stringify(input.prompt)}` : null,
      input.sourcePaths && input.sourcePaths.length > 0
        ? `sources:\n${input.sourcePaths.map((p) => `  - ${JSON.stringify(p)}`).join('\n')}`
        : null,
      '---',
      ''
    ]
      .filter((line): line is string => line !== null)
      .join('\n')

    await writeFile(path, `${frontmatter}\n${input.content}\n`, 'utf-8')

    return { id, title: input.title, type: input.type, path, relativePath: relative(this.dir, path), createdAt }
  }

  async listArtifacts(): Promise<ArtifactRecord[]> {
    const artifactsDir = join(this.dir, 'artifacts')
    if (!existsSync(artifactsDir)) return []
    const entries = await readdir(artifactsDir, { withFileTypes: true })
    const records: ArtifactRecord[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const path = join(artifactsDir, entry.name)
      const raw = await readFile(path, 'utf-8')
      const parsed = parseFrontmatter(raw)
      records.push({
        id: entry.name,
        title: parsed.title ?? entry.name,
        type: parsed.type ?? 'unknown',
        path,
        relativePath: relative(this.dir, path),
        createdAt: parsed.createdAt ?? ''
      })
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return records
  }

  async readArtifact(id: string): Promise<string> {
    const path = join(this.dir, 'artifacts', id)
    return readFile(path, 'utf-8')
  }

  private loadEvidence(chunkIds: string[]): EvidenceItem[] {
    return this.db.getChunksByIds(chunkIds).map((row, i) => ({
      n: i + 1,
      chunkId: row.chunk_id,
      relativePath: row.relative_path,
      location: row.location,
      snippet: row.text.slice(0, 1200)
    }))
  }

  private async indexOneFile(filePath: string): Promise<SourceRecord> {
    const stats = await stat(filePath)
    const relativePath = relative(this.dir, filePath).startsWith('..')
      ? filePath
      : relative(this.dir, filePath)
    const type = classifyType(filePath)
    const existing = this.db.getSourceByPath(filePath)
    const id = existing?.id ?? randomUUID()
    const modifiedTime = Math.floor(stats.mtimeMs)

    if (!isSupported(filePath)) {
      this.db.upsertSource({
        id,
        path: filePath,
        relative_path: relativePath,
        type,
        modified_time: modifiedTime,
        status: 'unsupported',
        last_indexed_time: null,
        error: 'Unsupported file type.'
      })
      return this.toRecord(id)
    }

    try {
      const chunks = await extractAndChunk(filePath)
      this.db.upsertSource({
        id,
        path: filePath,
        relative_path: relativePath,
        type,
        modified_time: modifiedTime,
        status: 'indexed',
        last_indexed_time: Date.now(),
        error: null
      })
      this.db.replaceChunks(id, chunks)
      return this.toRecord(id)
    } catch (err) {
      this.db.upsertSource({
        id,
        path: filePath,
        relative_path: relativePath,
        type,
        modified_time: modifiedTime,
        status: 'error',
        last_indexed_time: null,
        error: err instanceof Error ? err.message : String(err)
      })
      return this.toRecord(id)
    }
  }

  private toRecord(id: string): SourceRecord {
    const row = this.db
      .listSources()
      .find((r) => r.id === id)
    if (!row) throw new Error(`Source ${id} vanished after indexing`)
    return {
      id: row.id,
      path: row.path,
      relativePath: row.relative_path,
      type: row.type,
      modifiedTime: row.modified_time,
      status: row.status as SourceRecord['status'],
      lastIndexedTime: row.last_indexed_time,
      chunkCount: this.db.countChunks(row.id),
      error: row.error
    }
  }

  private async persistSourcesManifest(): Promise<void> {
    const sources = this.db.listSources()
    const manifest: { sources: SourcesManifestEntry[] } = {
      sources: sources.map((s) => ({ path: s.path }))
    }
    await writeFile(join(this.dir, SOURCES_FILE), JSON.stringify(manifest, null, 2), 'utf-8')
  }
}

async function expandToFiles(paths: string[]): Promise<string[]> {
  const results: string[] = []
  for (const p of paths) {
    const stats = await stat(p)
    if (stats.isDirectory()) {
      if (EXCLUDED_DIR_NAMES.has(basename(p))) continue
      const entries = await readdir(p, { withFileTypes: true })
      const children = entries.map((e) => join(p, e.name))
      results.push(...(await expandToFiles(children)))
    } else if (stats.isFile()) {
      results.push(p)
    }
  }
  return results
}

async function rememberRecentWorkspace(dir: string): Promise<void> {
  const file = join(app.getPath('userData'), RECENT_WORKSPACES_FILE)
  let recents: string[] = []
  if (existsSync(file)) {
    try {
      recents = JSON.parse(await readFile(file, 'utf-8'))
    } catch {
      recents = []
    }
  }
  recents = [dir, ...recents.filter((r) => r !== dir)].slice(0, 10)
  mkdirSync(app.getPath('userData'), { recursive: true })
  await writeFile(file, JSON.stringify(recents, null, 2), 'utf-8')
}

export async function getRecentWorkspaces(): Promise<string[]> {
  const file = join(app.getPath('userData'), RECENT_WORKSPACES_FILE)
  if (!existsSync(file)) return []
  try {
    return JSON.parse(await readFile(file, 'utf-8'))
  } catch {
    return []
  }
}

// App-wide, not workspace-scoped (like API keys) — which provider you've
// chosen isn't part of any one product context, and plain JSON is fine
// since a provider id is not a secret.
async function readAppSettings(): Promise<AppSettings> {
  const file = join(app.getPath('userData'), APP_SETTINGS_FILE)
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(await readFile(file, 'utf-8'))
  } catch {
    return {}
  }
}

async function writeAppSettings(settings: AppSettings): Promise<void> {
  mkdirSync(app.getPath('userData'), { recursive: true })
  await writeFile(join(app.getPath('userData'), APP_SETTINGS_FILE), JSON.stringify(settings, null, 2), 'utf-8')
}

async function getSelectedProviderId(): Promise<string> {
  const { selectedProviderId } = await readAppSettings()
  return selectedProviderId && isKnownProvider(selectedProviderId) ? selectedProviderId : DEFAULT_PROVIDER_ID
}

export async function setSelectedProvider(providerId: string): Promise<ProviderStatus> {
  if (!isKnownProvider(providerId)) throw new Error(`Unknown AI provider: ${providerId}`)
  await writeAppSettings({ ...(await readAppSettings()), selectedProviderId: providerId })
  return getProviderStatus()
}

// Resolves to the user's custom model string for this provider, or the
// provider's own default when none is set -- "no model picker" in
// decisions/0007 was deferred as a UI question, not an interface one; the
// adapter contract already accepts any model string via CompletionRequest.
async function getSelectedModelId(providerId: string): Promise<string> {
  const { selectedModels } = await readAppSettings()
  const custom = selectedModels?.[providerId]?.trim()
  return custom && custom.length > 0 ? custom : getProvider(providerId).defaultModel
}

// An empty/whitespace-only model clears the override and reverts to the
// provider's default, rather than storing an empty string that would then
// get sent to the provider's API as the model name.
export async function setSelectedModel(model: string): Promise<ProviderStatus> {
  const providerId = await getSelectedProviderId()
  const settings = await readAppSettings()
  const selectedModels = { ...(settings.selectedModels ?? {}) }
  const trimmed = model.trim()
  if (trimmed.length === 0) {
    delete selectedModels[providerId]
  } else {
    selectedModels[providerId] = trimmed
  }
  await writeAppSettings({ ...settings, selectedModels })
  return getProviderStatus()
}

export function listAvailableProviders(): ProviderInfo[] {
  return listProviders().map((p) => ({ id: p.id, displayName: p.displayName, defaultModel: p.defaultModel }))
}

// Minimal parser for the flat `key: "value"` frontmatter saveArtifact writes;
// not a general YAML parser, just enough to read back title/type/createdAt
// for the artifact list.
function parseFrontmatter(raw: string): { title?: string; type?: string; createdAt?: string } {
  const match = raw.match(/^---\n([\s\S]*?)\n---/)
  if (!match) return {}
  const result: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const lineMatch = line.match(/^(\w+):\s*(.*)$/)
    if (!lineMatch) continue
    const [, key, value] = lineMatch
    try {
      result[key] = JSON.parse(value)
    } catch {
      // Non-scalar fields (e.g. the `sources:` list) aren't needed for the listing.
    }
  }
  return result
}

export async function getProviderStatus(): Promise<ProviderStatus> {
  const providerId = await getSelectedProviderId()
  const provider = getProvider(providerId)
  return {
    providerId: provider.id,
    providerName: provider.displayName,
    model: await getSelectedModelId(providerId),
    configured: await hasApiKey(provider.id),
    encryptionAvailable: encryptionAvailable()
  }
}

export async function setProviderApiKey(apiKey: string): Promise<void> {
  await setApiKey(await getSelectedProviderId(), apiKey)
}

export async function clearProviderApiKey(): Promise<void> {
  await clearApiKey(await getSelectedProviderId())
}
