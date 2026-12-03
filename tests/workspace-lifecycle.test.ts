// Phase 4's own acceptance criterion for backup/export says "workspace
// migration and backup restore are exercised on representative data."
// decisions/0006 exercised exactly this -- nine checks against the real
// Workspace class and real files on disk -- but as an ad hoc script,
// written once and deleted (same pattern as decisions/0009/0011). This
// makes that specific acceptance criterion a permanent, re-run-on-every-PR
// check instead of a one-time verification nobody re-derives.
//
// Written with require() throughout (not `import`), same reasoning as
// workspace.test.ts: the electron stub must install before electron's
// first require(), in exact textual order.

// See workspace.test.ts for why this `export` is here.
export {}

const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const AdmZip = require('adm-zip')
const { describe, test } = require('./harness')

function installElectronStub(userDataDir: string): void {
  const electronPath = require.resolve('electron')
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: { getPath: (_name: string) => userDataDir },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
        decryptString: (buf: Buffer) => buf.toString('utf-8')
      }
    }
  } as unknown as NodeJS.Module
}

function freshWorkspaceModule(userDataDir: string): typeof import('../src/main/workspace') {
  installElectronStub(userDataDir)
  delete require.cache[require.resolve('../src/main/workspace')]
  delete require.cache[require.resolve('../src/main/secrets')]
  return require('../src/main/workspace')
}

interface Fixture {
  userDataDir: string
  workspaceDir: string
  sourceFile: string
  cleanup: () => void
}

function setupFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'productos-test-'))
  const userDataDir = join(root, 'userData')
  const workspaceDir = join(root, 'workspace')
  mkdirSync(userDataDir, { recursive: true })
  mkdirSync(workspaceDir, { recursive: true })
  const sourceFile = join(root, 'onboarding-notes.md')
  writeFileSync(sourceFile, '## Problem\nUsers drop off during onboarding.\n', 'utf-8')
  return { userDataDir, workspaceDir, sourceFile, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

describe('workspace lifecycle', () => {
  test('create -> addSources -> search finds the indexed source', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const ws = await Workspace.create(fx.workspaceDir)
      const result = await ws.addSources([fx.sourceFile])
      assert.equal(result.skipped.length, 0)

      const hits = await ws.search('onboarding', 10)
      assert.ok(hits.length > 0, 'expected the indexed source to be found by search')
      ws.close()
    } finally {
      fx.cleanup()
    }
  })

  test('deleting .product-ide/ and reopening auto-rebuilds the index from sources.json', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const ws = await Workspace.create(fx.workspaceDir)
      await ws.addSources([fx.sourceFile])
      ws.close()

      rmSync(join(fx.workspaceDir, '.product-ide'), { recursive: true, force: true })
      assert.equal(existsSync(join(fx.workspaceDir, '.product-ide')), false)

      const reopened = await Workspace.open(fx.workspaceDir)
      const hits = await reopened.search('onboarding', 10)
      assert.ok(hits.length > 0, 'PRIVACY.md promises deleting .product-ide/ loses no data -- search must still work')
      reopened.close()
    } finally {
      fx.cleanup()
    }
  })

  test('exportToArchive produces a zip with metadata/manifest/artifacts but never .product-ide/', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const ws = await Workspace.create(fx.workspaceDir)
      await ws.addSources([fx.sourceFile])
      await ws.saveArtifact({ title: 'My PRD', type: 'prd', content: '# My PRD\n\nSome content.' })

      const zipPath = join(fx.userDataDir, 'export.zip')
      await ws.exportToArchive(zipPath)
      ws.close()

      assert.ok(existsSync(zipPath))
      const entries = new AdmZip(zipPath).getEntries().map((e: { entryName: string }) => e.entryName)
      assert.ok(entries.includes('product-ide.json'))
      assert.ok(entries.includes('sources.json'))
      assert.ok(entries.includes('export-manifest.json'))
      assert.ok(entries.some((name: string) => name.startsWith('artifacts/')))
      assert.ok(
        entries.every((name: string) => !name.startsWith('.product-ide')),
        `export must never include the disposable cache, got: ${JSON.stringify(entries)}`
      )
    } finally {
      fx.cleanup()
    }
  })

  test('importFromArchive restores a workspace whose index auto-rebuilds and whose artifact survives', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const original = await Workspace.create(fx.workspaceDir)
      await original.addSources([fx.sourceFile])
      await original.saveArtifact({ title: 'My PRD', type: 'prd', content: '# My PRD\n\nSome content.' })
      const zipPath = join(fx.userDataDir, 'export.zip')
      await original.exportToArchive(zipPath)
      original.close()

      const restoreDir = join(fx.userDataDir, 'restored')
      const restored = await Workspace.importFromArchive(zipPath, restoreDir)

      const hits = await restored.search('onboarding', 10)
      assert.ok(hits.length > 0, 'restored workspace must auto-rebuild its index from the restored sources.json')

      const artifacts = await restored.listArtifacts()
      assert.equal(artifacts.length, 1)
      assert.equal(artifacts[0].title, 'My PRD')
      restored.close()
    } finally {
      fx.cleanup()
    }
  })

  test('importFromArchive refuses a non-empty destination directory', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const original = await Workspace.create(fx.workspaceDir)
      await original.addSources([fx.sourceFile])
      const zipPath = join(fx.userDataDir, 'export.zip')
      await original.exportToArchive(zipPath)
      original.close()

      const clutteredDir = join(fx.userDataDir, 'cluttered')
      mkdirSync(clutteredDir, { recursive: true })
      writeFileSync(join(clutteredDir, 'unrelated.txt'), 'pre-existing file', 'utf-8')

      await assert.rejects(() => Workspace.importFromArchive(zipPath, clutteredDir), /empty folder/i)
    } finally {
      fx.cleanup()
    }
  })

  test('importFromArchive refuses a directory that already has a workspace', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const original = await Workspace.create(fx.workspaceDir)
      await original.addSources([fx.sourceFile])
      const zipPath = join(fx.userDataDir, 'export.zip')
      await original.exportToArchive(zipPath)
      original.close()

      await assert.rejects(
        () => Workspace.importFromArchive(zipPath, fx.workspaceDir),
        /already contains a ProductOS workspace/i
      )
    } finally {
      fx.cleanup()
    }
  })

  test('removeSource drops a source from the index, and rescan drops one whose file was deleted', async () => {
    const fx = setupFixture()
    try {
      const { Workspace } = freshWorkspaceModule(fx.userDataDir)
      const ws = await Workspace.create(fx.workspaceDir)
      await ws.addSources([fx.sourceFile])
      const [source] = await ws.listSources()
      assert.ok(source)

      await ws.removeSource(source.id)
      assert.deepEqual(await ws.listSources(), [])

      // Re-add, then delete the underlying file on disk and rescan.
      await ws.addSources([fx.sourceFile])
      rmSync(fx.sourceFile, { force: true })
      const summary = await ws.rescan()
      assert.equal(summary.removed, 1)
      assert.deepEqual(await ws.listSources(), [])
      ws.close()
    } finally {
      fx.cleanup()
    }
  })

  test('ask() sends the selected custom model, not the provider default, to the AI call', async () => {
    const fx = setupFixture()
    const originalFetch = globalThis.fetch
    try {
      const workspaceModule = freshWorkspaceModule(fx.userDataDir)
      await workspaceModule.setSelectedProvider('anthropic')
      await workspaceModule.setProviderApiKey('sk-ant-test-key')
      await workspaceModule.setSelectedModel('claude-custom-model')

      const requestBodies: unknown[] = []
      globalThis.fetch = (async (_url: string, init: RequestInit) => {
        requestBodies.push(JSON.parse(init.body as string))
        return {
          ok: true,
          status: 200,
          text: async () => '',
          json: async () => ({ content: [{ type: 'text', text: 'an answer' }] })
        } as unknown as Response
      }) as typeof fetch

      const ws = await workspaceModule.Workspace.create(fx.workspaceDir)
      const result = await ws.ask('what is the status?', [])
      ws.close()

      assert.equal(result.model, 'claude-custom-model')
      assert.equal(requestBodies.length, 1)
      assert.equal((requestBodies[0] as { model: string }).model, 'claude-custom-model')
    } finally {
      globalThis.fetch = originalFetch
      fx.cleanup()
    }
  })
})
