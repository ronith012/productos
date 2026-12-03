// Regression coverage for WorkspaceDb -- the module decisions/0011 found a
// real O(N^2) bug in. Until now every check here was a hand-written,
// uncommitted "tmp-test-*.cjs" script re-created from scratch and deleted
// after use (see decisions/0009, 0011); this makes that verification
// permanent so a future change to db.ts gets a real regression check
// instead of relying on someone re-deriving the same ad hoc script again.

import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkspaceDb, type ChunkRow, type SourceRow } from '../src/main/db'
import { describe, test } from './harness'

function tempWorkspace(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function makeSource(id: string, overrides: Partial<SourceRow> = {}): SourceRow {
  return {
    id,
    path: `/fake/${id}.md`,
    relative_path: `${id}.md`,
    type: 'markdown',
    modified_time: Date.now(),
    status: 'indexed',
    last_indexed_time: Date.now(),
    error: null,
    ...overrides
  }
}

function makeChunk(id: string, seq: number, text: string, location: string | null = null): Omit<ChunkRow, 'source_id'> {
  return { id, seq, location, text }
}

describe('db', () => {
  test('upsertSource + listSources returns inserted sources, ordered by relative_path', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('b', { relative_path: 'b.md' }))
      db.upsertSource(makeSource('a', { relative_path: 'a.md' }))
      const rows = db.listSources()
      assert.deepEqual(
        rows.map((r) => r.id),
        ['a', 'b']
      )
      db.close()
    } finally {
      cleanup()
    }
  })

  test('upsertSource on an existing path updates in place rather than duplicating', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('a', { path: '/fake/a.md', status: 'pending' }))
      db.upsertSource(makeSource('a-renamed-id', { path: '/fake/a.md', status: 'indexed' }))
      const rows = db.listSources()
      assert.equal(rows.length, 1)
      assert.equal(rows[0].status, 'indexed')
      db.close()
    } finally {
      cleanup()
    }
  })

  test('replaceChunks indexes text that search can then find', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('s1'))
      db.replaceChunks('s1', [makeChunk('c1', 0, 'onboarding friction for new users', 'Problem')])

      const results = db.search('onboarding', 10)
      assert.equal(results.length, 1)
      assert.equal(results[0].chunk_id, 'c1')
      assert.equal(results[0].source_id, 's1')
      assert.equal(results[0].location, 'Problem')
      db.close()
    } finally {
      cleanup()
    }
  })

  test('replaceChunks on the same source replaces rather than accumulates', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('s1'))
      db.replaceChunks('s1', [makeChunk('c1', 0, 'pricing tier analysis')])
      db.replaceChunks('s1', [makeChunk('c2', 0, 'pricing tier analysis revised')])

      assert.equal(db.countChunks('s1'), 1)
      const results = db.search('pricing', 10)
      assert.equal(results.length, 1)
      assert.equal(results[0].chunk_id, 'c2')
      db.close()
    } finally {
      cleanup()
    }
  })

  test('deleteSource removes its chunks from both the table and the fts index', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('s1'))
      db.upsertSource(makeSource('s2'))
      db.replaceChunks('s1', [makeChunk('c1', 0, 'checkout bug triage notes')])
      db.replaceChunks('s2', [makeChunk('c2', 0, 'checkout flow redesign notes')])

      db.deleteSource('s1')

      assert.equal(db.countChunks('s1'), 0)
      assert.equal(db.listSources().some((s) => s.id === 's1'), false)
      // The real regression this guards: chunks_fts must not still match a
      // deleted source's text (the external-content-table + trigger fix in
      // decisions/0011 is what keeps this in sync, not manual bookkeeping).
      const results = db.search('checkout', 10)
      assert.deepEqual(
        results.map((r) => r.source_id),
        ['s2']
      )
      db.close()
    } finally {
      cleanup()
    }
  })

  test('getChunksByIds preserves the requested order and drops ids that no longer exist', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('s1'))
      db.replaceChunks('s1', [
        makeChunk('c1', 0, 'first chunk'),
        makeChunk('c2', 1, 'second chunk'),
        makeChunk('c3', 2, 'third chunk')
      ])

      const rows = db.getChunksByIds(['c3', 'missing', 'c1'])
      assert.deepEqual(rows.map((r) => r.chunk_id), ['c3', 'c1'])
      db.close()
    } finally {
      cleanup()
    }
  })

  test('search on an empty or punctuation-only query returns no results instead of throwing', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.upsertSource(makeSource('s1'))
      db.replaceChunks('s1', [makeChunk('c1', 0, 'some text')])

      assert.deepEqual(db.search('', 10), [])
      assert.deepEqual(db.search('   ', 10), [])
      assert.deepEqual(db.search('--- ???', 10), [])
      db.close()
    } finally {
      cleanup()
    }
  })

  test('transaction() rolls up multiple writes without breaking replaceChunks\' own nested transaction', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      const db = new WorkspaceDb(dir)
      db.transaction(() => {
        db.upsertSource(makeSource('s1'))
        db.replaceChunks('s1', [makeChunk('c1', 0, 'batched write')])
        db.upsertSource(makeSource('s2'))
        db.replaceChunks('s2', [makeChunk('c2', 0, 'batched write two')])
      })

      assert.equal(db.listSources().length, 2)
      assert.equal(db.search('batched', 10).length, 2)
      db.close()
    } finally {
      cleanup()
    }
  })

  test('opening a database at an old schema version wipes and rebuilds it rather than throwing', () => {
    const { dir, cleanup } = tempWorkspace()
    try {
      // Build a real v2 database first (so the file exists at the expected
      // path), then reach around WorkspaceDb to force its on-disk version
      // back down -- simulating what a v0.1.0 install's cache looks like to
      // a newer build, per decisions/0011's migration-by-wipe approach.
      const seed = new WorkspaceDb(dir)
      seed.upsertSource(makeSource('stale'))
      seed.close()

      const raw = new Database(join(dir, '.product-ide', 'index.sqlite'))
      raw.pragma('user_version = 1')
      raw.close()

      const reopened = new WorkspaceDb(dir)
      assert.deepEqual(reopened.listSources(), [])
      // And it's not just empty -- it's fully functional afterward.
      reopened.upsertSource(makeSource('fresh'))
      reopened.replaceChunks('fresh', [makeChunk('c1', 0, 'works after migration')])
      assert.equal(reopened.search('works', 10).length, 1)
      reopened.close()
    } finally {
      cleanup()
    }
  })
})
