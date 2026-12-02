import Database from 'better-sqlite3'
import { join } from 'node:path'
import { existsSync, mkdirSync, rmSync } from 'node:fs'

export interface SourceRow {
  id: string
  path: string
  relative_path: string
  type: string
  modified_time: number
  status: string
  last_indexed_time: number | null
  error: string | null
}

export interface ChunkRow {
  id: string
  source_id: string
  seq: number
  location: string | null
  text: string
}

// Schema version 2: chunks_fts is an "external content" FTS5 index over
// `chunks` (content='chunks', content_rowid='rowid'), kept in sync by
// triggers instead of being populated by hand. Version 1 stored source_id/
// chunk_id/location as UNINDEXED columns directly on chunks_fts so a lookup
// by source_id (needed on every replaceChunks/deleteSource call) could read
// them without a join -- but FTS5 can only filter UNINDEXED columns with a
// full table scan, there being no secondary index on them. That made every
// per-source delete O(table size), and a bulk add of N sources O(N^2)
// overall -- confirmed with `npm run bench:perf` (5000 synthetic docs: ~5.4s
// of DB-write time, growing much faster than linearly with doc count).
// Version 2 instead deletes/inserts rows in `chunks` (indexed by
// idx_chunks_source_id, so O(log n) per source) and lets triggers below
// mirror that into chunks_fts by rowid, which FTS5 can do in O(1)-ish time
// regardless of table size. Same benchmark after this change: DB-write time
// stops growing superlinearly (see decisions/0011-performance-work.md).
const CURRENT_SCHEMA_VERSION = 2

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  relative_path TEXT NOT NULL,
  type TEXT NOT NULL,
  modified_time INTEGER NOT NULL,
  status TEXT NOT NULL,
  last_indexed_time INTEGER,
  error TEXT
);

CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  location TEXT,
  text TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_source_id ON chunks(source_id);

-- Only the text column needs to be full-text searchable; everything else a
-- search result needs (chunk id, source id, location) is read back by
-- joining to chunks/sources via rowid, not duplicated into the fts index.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  text,
  content='chunks',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;

CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;

CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;
`

// This is the app's only persisted, rebuildable cache: deleting .product-ide/ never
// loses user data, only the search index derived from it.
export class WorkspaceDb {
  private readonly db: Database.Database

  constructor(workspaceDir: string) {
    const cacheDir = join(workspaceDir, '.product-ide')
    mkdirSync(cacheDir, { recursive: true })
    const dbPath = join(cacheDir, 'index.sqlite')
    this.db = WorkspaceDb.openAtCurrentSchema(dbPath)
    this.db.exec(SCHEMA)
  }

  // Opens the database file, and if its on-disk schema version doesn't
  // match what this build expects, wipes it and starts fresh rather than
  // attempting a row-level migration. Safe specifically because this file
  // is a disposable, rebuildable cache (see PRIVACY.md) -- the caller
  // (Workspace.open) already re-indexes from sources.json whenever
  // listSources() comes back empty, which a wipe naturally triggers.
  private static openAtCurrentSchema(dbPath: string): Database.Database {
    let db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')

    const version = db.pragma('user_version', { simple: true }) as number
    if (version !== CURRENT_SCHEMA_VERSION) {
      db.close()
      for (const suffix of ['', '-wal', '-shm']) {
        if (existsSync(dbPath + suffix)) rmSync(dbPath + suffix)
      }
      db = new Database(dbPath)
      db.pragma('journal_mode = WAL')
      db.pragma('synchronous = NORMAL')
      db.pragma('foreign_keys = ON')
      db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION}`)
    }
    return db
  }

  close(): void {
    this.db.close()
  }

  // Lets a caller batch several otherwise-separate writes (e.g. many
  // upsertSource/replaceChunks pairs across a bulk addSources/rescan) into
  // one transaction instead of one per call. better-sqlite3 nests
  // transaction() calls as savepoints automatically, so replaceChunks'
  // own internal transaction still works correctly when called from inside
  // this one.
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)()
  }

  upsertSource(row: SourceRow): void {
    this.db
      .prepare(
        `INSERT INTO sources (id, path, relative_path, type, modified_time, status, last_indexed_time, error)
         VALUES (@id, @path, @relative_path, @type, @modified_time, @status, @last_indexed_time, @error)
         ON CONFLICT(path) DO UPDATE SET
           relative_path = @relative_path,
           type = @type,
           modified_time = @modified_time,
           status = @status,
           last_indexed_time = @last_indexed_time,
           error = @error`
      )
      .run(row)
  }

  getSourceByPath(path: string): SourceRow | undefined {
    return this.db.prepare('SELECT * FROM sources WHERE path = ?').get(path) as SourceRow | undefined
  }

  listSources(): SourceRow[] {
    return this.db.prepare('SELECT * FROM sources ORDER BY relative_path').all() as SourceRow[]
  }

  countChunks(sourceId: string): number {
    const row = this.db.prepare('SELECT COUNT(*) as n FROM chunks WHERE source_id = ?').get(sourceId) as {
      n: number
    }
    return row.n
  }

  // Only `chunks` and `sources` are written here -- chunks_fts is kept in
  // sync automatically by the triggers in SCHEMA, by rowid, which is what
  // makes this O(log n) per source instead of the O(table size) scan the
  // old hand-maintained chunks_fts deletes required (see the comment above
  // CURRENT_SCHEMA_VERSION).
  deleteSource(sourceId: string): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(sourceId)
      this.db.prepare('DELETE FROM sources WHERE id = ?').run(sourceId)
    })
    tx()
  }

  replaceChunks(sourceId: string, chunks: Omit<ChunkRow, 'source_id'>[]): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(sourceId)
      const insertChunk = this.db.prepare(
        'INSERT INTO chunks (id, source_id, seq, location, text) VALUES (?, ?, ?, ?, ?)'
      )
      for (const chunk of chunks) {
        insertChunk.run(chunk.id, sourceId, chunk.seq, chunk.location, chunk.text)
      }
    })
    tx()
  }

  getChunksByIds(
    chunkIds: string[]
  ): Array<{ chunk_id: string; location: string | null; text: string; relative_path: string }> {
    if (chunkIds.length === 0) return []
    const placeholders = chunkIds.map(() => '?').join(',')
    const rows = this.db
      .prepare(
        `SELECT c.id as chunk_id, c.location as location, c.text as text, s.relative_path as relative_path
         FROM chunks c JOIN sources s ON s.id = c.source_id
         WHERE c.id IN (${placeholders})`
      )
      .all(...chunkIds) as Array<{ chunk_id: string; location: string | null; text: string; relative_path: string }>
    const byId = new Map(rows.map((r) => [r.chunk_id, r]))
    // Preserve the order the caller asked for (the order shown in the UI
    // preview), not whatever order SQLite happens to return.
    return chunkIds.map((id) => byId.get(id)).filter((r): r is (typeof rows)[number] => Boolean(r))
  }

  search(query: string, limit: number): Array<{
    chunk_id: string
    source_id: string
    location: string | null
    text: string
    score: number
    path: string
    relative_path: string
  }> {
    const sanitized = sanitizeFtsQuery(query)
    if (!sanitized) return []
    // chunks_fts only indexes `text`; chunk id, source id, and location come
    // from `chunks` via the implicit rowid every fts5-with-content() match
    // carries, not from columns duplicated into the fts index.
    return this.db
      .prepare(
        `SELECT
           c.id as chunk_id,
           c.source_id as source_id,
           c.location as location,
           c.text as text,
           bm25(chunks_fts) as score,
           s.path as path,
           s.relative_path as relative_path
         FROM chunks_fts f
         JOIN chunks c ON c.rowid = f.rowid
         JOIN sources s ON s.id = c.source_id
         WHERE chunks_fts MATCH ?
         ORDER BY score
         LIMIT ?`
      )
      .all(sanitized, limit) as any
  }
}

// FTS5 MATCH treats quotes, hyphens, and other punctuation as query syntax.
// Users type plain questions, not FTS5 query syntax, so strip anything that
// isn't a word character and let FTS5 OR the terms together.
function sanitizeFtsQuery(raw: string): string | null {
  const terms = raw
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((t) => t.length > 0)
    .map((t) => `"${t}"*`)
  if (terms.length === 0) return null
  return terms.join(' OR ')
}
