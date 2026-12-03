// Typed contract between the renderer and the main-process application service.
// Keep this the single source of truth for channel names and payload shapes.

export type SourceStatus = 'pending' | 'indexing' | 'indexed' | 'error' | 'unsupported'

export interface WorkspaceInfo {
  path: string
  name: string
  createdAt: string
}

export interface SourceRecord {
  id: string
  path: string
  relativePath: string
  type: string
  modifiedTime: number
  status: SourceStatus
  lastIndexedTime: number | null
  chunkCount: number
  error: string | null
}

export interface RescanSummary {
  added: number
  updated: number
  removed: number
  errored: number
}

export interface SearchResultItem {
  chunkId: string
  sourceId: string
  sourcePath: string
  relativePath: string
  location: string | null
  snippet: string
  score: number
}

export interface AddSourcesResult {
  sources: SourceRecord[]
  skipped: { path: string; reason: string }[]
}

export interface ProviderStatus {
  providerId: string
  providerName: string
  model: string
  configured: boolean
  encryptionAvailable: boolean
}

export interface ProviderInfo {
  id: string
  displayName: string
  defaultModel: string
}

export interface CitationRef {
  n: number
  chunkId: string
  relativePath: string
  location: string | null
}

export interface AskResult {
  answer: string
  citations: CitationRef[]
  coverage: 'grounded' | 'none'
  providerId: string
  model: string
}

export interface ArtifactTypeInfo {
  id: string
  label: string
}

export interface GenerateArtifactResult {
  content: string
  citations: CitationRef[]
  coverage: 'grounded' | 'none'
}

export interface ArtifactRecord {
  id: string
  title: string
  type: string
  path: string
  relativePath: string
  createdAt: string
}

export interface SaveArtifactInput {
  title: string
  type: string
  content: string
  prompt?: string
  sourcePaths?: string[]
}

// Renderer -> main (invoke/handle)
export interface ProductOSApi {
  pickWorkspaceDirectory(): Promise<string | null>
  createWorkspace(dirPath: string): Promise<WorkspaceInfo>
  openWorkspace(dirPath: string): Promise<WorkspaceInfo>
  getRecentWorkspaces(): Promise<string[]>
  exportWorkspace(): Promise<string | null>
  importWorkspace(): Promise<WorkspaceInfo | null>

  pickSourcePaths(): Promise<string[]>
  addSources(paths: string[]): Promise<AddSourcesResult>
  listSources(): Promise<SourceRecord[]>
  removeSource(sourceId: string): Promise<void>
  rescan(): Promise<RescanSummary>

  search(query: string, limit?: number): Promise<SearchResultItem[]>

  getProviderStatus(): Promise<ProviderStatus>
  listProviders(): Promise<ProviderInfo[]>
  setSelectedProvider(providerId: string): Promise<ProviderStatus>
  setSelectedModel(model: string): Promise<ProviderStatus>
  setApiKey(apiKey: string): Promise<void>
  clearApiKey(): Promise<void>
  ask(question: string, chunkIds: string[]): Promise<AskResult>

  listArtifactTypes(): Promise<ArtifactTypeInfo[]>
  generateArtifact(type: string, topic: string, chunkIds: string[]): Promise<GenerateArtifactResult>
  saveArtifact(input: SaveArtifactInput): Promise<ArtifactRecord>
  listArtifacts(): Promise<ArtifactRecord[]>
  readArtifact(id: string): Promise<string>
}

export const IPC_CHANNELS = {
  pickWorkspaceDirectory: 'workspace:pickDirectory',
  createWorkspace: 'workspace:create',
  openWorkspace: 'workspace:open',
  getRecentWorkspaces: 'workspace:recent',
  exportWorkspace: 'workspace:export',
  importWorkspace: 'workspace:import',
  pickSourcePaths: 'sources:pickPaths',
  addSources: 'sources:add',
  listSources: 'sources:list',
  removeSource: 'sources:remove',
  rescan: 'sources:rescan',
  search: 'context:search',

  getProviderStatus: 'ai:getProviderStatus',
  listProviders: 'ai:listProviders',
  setSelectedProvider: 'ai:setSelectedProvider',
  setSelectedModel: 'ai:setSelectedModel',
  setApiKey: 'ai:setApiKey',
  clearApiKey: 'ai:clearApiKey',
  ask: 'ai:ask',

  listArtifactTypes: 'artifacts:listTypes',
  generateArtifact: 'artifacts:generate',
  saveArtifact: 'artifacts:save',
  listArtifacts: 'artifacts:list',
  readArtifact: 'artifacts:read'
} as const
