// Makes decisions/0009's audit permanent: Phase 4's third acceptance
// criterion is "new source/provider adapters cannot bypass permission,
// disclosure, and deletion behavior." 0009 checked all three by hand for
// the PDF and OpenAI adapters and wrote down the method -- this encodes
// that same method as tests that re-run it on every PR, for any future
// adapter too, instead of relying on someone re-deriving it by hand again.

import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listProviders } from '../src/main/ai'
import { WorkspaceDb } from '../src/main/db'
import { extractAndChunk } from '../src/main/indexer'
import { describe, test } from './harness'

const SRC_MAIN_DIR = join(__dirname, '..', 'src', 'main')
const PDF_FIXTURE = join(__dirname, '..', 'eval', 'corpus', 'launch-readiness.pdf')

function listTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...listTsFiles(full))
    } else if (full.endsWith('.ts')) {
      out.push(full)
    }
  }
  return out
}

describe('adapter permission audit', () => {
  test('permission: no timer-based trigger exists in src/main that could fire an AI call without an explicit user action', () => {
    // decisions/0009's method: grep every src/main file for setInterval/
    // setTimeout. None existed when that audit ran; this guards against one
    // being added later (a background sync/polling feature, for instance)
    // without someone re-checking it against this exact criterion.
    const offenders: string[] = []
    for (const file of listTsFiles(SRC_MAIN_DIR)) {
      const content = readFileSync(file, 'utf-8')
      if (/\bsetInterval\s*\(|\bsetTimeout\s*\(/.test(content)) offenders.push(file)
    }
    assert.deepEqual(offenders, [], `found a timer-based trigger in: ${offenders.join(', ')}`)
  })

  test('permission: provider.complete() is only ever called from workspace.ts (ask/generateArtifact)', () => {
    const callSites: string[] = []
    for (const file of listTsFiles(SRC_MAIN_DIR)) {
      const content = readFileSync(file, 'utf-8')
      if (/\.complete\s*\(/.test(content)) callSites.push(file)
    }
    assert.deepEqual(
      callSites,
      [join(SRC_MAIN_DIR, 'workspace.ts')],
      'a provider adapter must only ever be invoked through Workspace.ask()/generateArtifact(), ' +
        'which are the only paths reachable from an explicit user action (the Ask/Generate buttons)'
    )
  })

  test('deletion: removing a PDF source removes it from the index as completely as any other source type', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
    try {
      const db = new WorkspaceDb(dir)
      const chunks = await extractAndChunk(PDF_FIXTURE)
      assert.ok(chunks.length > 0, 'fixture PDF must actually extract text to be a meaningful check')

      db.upsertSource({
        id: 'pdf-1',
        path: PDF_FIXTURE,
        relative_path: 'launch-readiness.pdf',
        type: 'pdf',
        modified_time: Date.now(),
        status: 'indexed',
        last_indexed_time: Date.now(),
        error: null
      })
      db.replaceChunks('pdf-1', chunks)

      const beforeDelete = db.search('launch readiness', 10)
      assert.ok(beforeDelete.length > 0, 'the PDF source must be searchable before deletion')

      db.deleteSource('pdf-1')

      assert.equal(db.countChunks('pdf-1'), 0)
      const afterDelete = db.search('launch readiness', 10)
      assert.equal(
        afterDelete.filter((r) => r.source_id === 'pdf-1').length,
        0,
        'deleting a PDF source must remove its chunks from the search index, not just the source record'
      )
      db.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('disclosure: PRIVACY.md still names every registered AI provider', () => {
    const privacyDoc = readFileSync(join(__dirname, '..', 'PRIVACY.md'), 'utf-8')
    // Read provider names the same way the app does, rather than hardcoding
    // the list here, so adding a provider without updating PRIVACY.md fails
    // this check instead of silently drifting (same disclosure claim
    // decisions/0009 audited by hand).
    for (const provider of listProviders()) {
      assert.ok(
        new RegExp(provider.displayName, 'i').test(privacyDoc),
        `PRIVACY.md should mention "${provider.displayName}" -- a provider was added without updating disclosure`
      )
    }
  })
})
