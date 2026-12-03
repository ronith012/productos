// Tests workspace.ts's provider-selection settings (setSelectedProvider /
// listAvailableProviders / getProviderStatus) and the API-key storage in
// secrets.ts that they sit on top of. Both modules `import { app,
// safeStorage } from 'electron'` at load time, so testing them outside a
// real Electron GUI process needs a fake electron module installed into
// require.cache *before* they're first required -- the exact require.cache
// stub this phase's earlier ad hoc verification scripts used (decisions/
// 0007, 0009), made permanent instead of re-derived and deleted each time
// (see decisions/0012, which named this as a follow-up).
//
// Written with require() instead of `import` throughout, deliberately: the
// stub has to be installed before electron's first require(), and require()
// calls run in exact textual order with no transpiler import-hoisting to
// reason about.

// An `export` makes TS treat this file as its own module scope rather than
// a global script -- otherwise top-level `const`s here collide with same-
// named `const`s in other require()-only test files compiled together.
export {}

const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { describe, test } = require('./harness')

function installElectronStub(userDataDir: string): void {
  const electronPath = require.resolve('electron')
  // Only a handful of Module's real fields matter to require()'s callers
  // (id/filename/loaded/exports); the rest are irrelevant to a stub that's
  // never traversed as a real module record, hence the cast.
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: { getPath: (_name: string) => userDataDir },
      safeStorage: {
        isEncryptionAvailable: () => true,
        // Not real encryption -- this is a test double standing in for the
        // OS keychain, not a security boundary. Good enough to verify
        // ProductOS's own read/write/clear logic around it.
        encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
        decryptString: (buf: Buffer) => buf.toString('utf-8')
      }
    }
  } as unknown as NodeJS.Module
}

// Each test gets its own userData dir and its own fresh module instance:
// workspace.ts/secrets.ts resolve `app.getPath('userData')` once per module
// load (implicitly, every time they call it), so busting their cache
// entries and re-requiring after installing a stub bound to a new dir keeps
// tests isolated from each other.
function freshWorkspaceModule(userDataDir: string): typeof import('../src/main/workspace') {
  installElectronStub(userDataDir)
  delete require.cache[require.resolve('../src/main/workspace')]
  delete require.cache[require.resolve('../src/main/secrets')]
  return require('../src/main/workspace')
}

describe('workspace settings', () => {
  test('listAvailableProviders includes both known providers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      const ids = workspace.listAvailableProviders().map((p) => p.id)
      assert.ok(ids.includes('anthropic'), `expected anthropic in ${JSON.stringify(ids)}`)
      assert.ok(ids.includes('openai'), `expected openai in ${JSON.stringify(ids)}`)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('setSelectedProvider rejects an unknown provider id', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      await assert.rejects(() => workspace.setSelectedProvider('not-a-real-provider'), /Unknown AI provider/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('setSelectedProvider persists the choice and getProviderStatus reflects it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      const status = await workspace.setSelectedProvider('openai')
      assert.equal(status.providerId, 'openai')

      const after = await workspace.getProviderStatus()
      assert.equal(after.providerId, 'openai')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('API keys are stored per provider: switching providers does not expose or clear another provider\'s key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      await workspace.setSelectedProvider('openai')
      await workspace.setProviderApiKey('sk-test-123')
      assert.equal((await workspace.getProviderStatus()).configured, true)

      await workspace.setSelectedProvider('anthropic')
      assert.equal(
        (await workspace.getProviderStatus()).configured,
        false,
        "anthropic must not appear configured just because openai's key was set"
      )

      await workspace.setSelectedProvider('openai')
      assert.equal(
        (await workspace.getProviderStatus()).configured,
        true,
        "openai's key must still be there after switching away and back"
      )

      await workspace.clearProviderApiKey()
      assert.equal((await workspace.getProviderStatus()).configured, false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('getProviderStatus().model defaults to the provider\'s own defaultModel', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      const [anthropic, openai] = workspace.listAvailableProviders().sort((a, b) => (a.id < b.id ? -1 : 1))

      await workspace.setSelectedProvider('anthropic')
      assert.equal((await workspace.getProviderStatus()).model, anthropic.defaultModel)

      await workspace.setSelectedProvider('openai')
      assert.equal((await workspace.getProviderStatus()).model, openai.defaultModel)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('setSelectedModel persists a per-provider override that survives switching away and back', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      await workspace.setSelectedProvider('openai')
      const status = await workspace.setSelectedModel('gpt-4o')
      assert.equal(status.model, 'gpt-4o')

      await workspace.setSelectedProvider('anthropic')
      const anthropicDefault = workspace.listAvailableProviders().find((p) => p.id === 'anthropic')?.defaultModel
      assert.equal(
        (await workspace.getProviderStatus()).model,
        anthropicDefault,
        "switching providers must not carry openai's custom model over to anthropic"
      )

      await workspace.setSelectedProvider('openai')
      assert.equal(
        (await workspace.getProviderStatus()).model,
        'gpt-4o',
        "openai's custom model must still be there after switching away and back"
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('setSelectedModel with an empty/whitespace string clears the override back to the default', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const workspace = freshWorkspaceModule(dir)
      await workspace.setSelectedProvider('openai')
      await workspace.setSelectedModel('gpt-4o')
      const cleared = await workspace.setSelectedModel('   ')
      const openaiDefault = workspace.listAvailableProviders().find((p) => p.id === 'openai')?.defaultModel
      assert.equal(cleared.model, openaiDefault)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
