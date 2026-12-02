import Database from 'better-sqlite3'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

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

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  chunk_id UNINDEXED,
  source_id UNINDEXED,
  location UNINDEXED,
  text
);
`

// This is the app's only persisted, rebuildable cache: deleting .product-ide/ never
// loses user data, only the search index derived from it.
export class WorkspaceDb {
  private readonly db: Database.Database

  constructor(workspaceDir: string) {
    const cacheDir = join(workspaceDir, '.product-ide')
    mkdirSync(cacheDir, { recursive: true })
    this.db = new Database(join(cacheDir, 'index.sqlite'))
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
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

  deleteSource(sourceId: string): void {
    const tx = this.db.transaction(() => {
      this.db.exec('DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE source_id = ?)')
      this.db.prepare('DELETE FROM chunks_fts WHERE source_id = ?').run(sourceId)
      this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(sourceId)
      this.db.prepare('DELETE FROM sources WHERE id = ?').run(sourceId)
    })
    tx()
  }

  replaceChunks(sourceId: string, chunks: Omit<ChunkRow, 'source_id'>[]): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM chunks_fts WHERE source_id = ?').run(sourceId)
      this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(sourceId)
      const insertChunk = this.db.prepare(
        'INSERT INTO chunks (id, source_id, seq, location, text) VALUES (?, ?, ?, ?, ?)'
      )
      const insertFts = this.db.prepare(
        'INSERT INTO chunks_fts (chunk_id, source_id, location, text) VALUES (?, ?, ?, ?)'
      )
      for (const chunk of chunks) {
        insertChunk.run(chunk.id, sourceId, chunk.seq, chunk.location, chunk.text)
        insertFts.run(chunk.id, sourceId, chunk.location, chunk.text)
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
    return this.db
      .prepare(
        `SELECT
           f.chunk_id as chunk_id,
           f.source_id as source_id,
           f.location as location,
           f.text as text,
           bm25(chunks_fts) as score,
           s.path as path,
           s.relative_path as relative_path
         FROM chunks_fts f
         JOIN sources s ON s.id = f.source_id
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
