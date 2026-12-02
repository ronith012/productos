import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { WorkspaceDb } from '../src/main/db'
import { extractAndChunk } from '../src/main/indexer'

// Phase 4's "performance work" item, benchmark-driven rather than guessed:
// generates a synthetic workspace of realistic size and shape, measures the
// indexing and search paths against the real WorkspaceDb/extractAndChunk
// code (not a reimplementation -- same principle as eval/run-retrieval-eval.ts),
// and reports numbers a later change can be compared against.
//
// Deliberately exercises WorkspaceDb directly rather than the full Workspace
// class, so this script needs no Electron `app` API stub: indexing's SQL
// writes (the part under benchmark) don't depend on anything Electron-only.

const DOC_COUNT = Number(process.env.BENCH_DOC_COUNT ?? 500)
const SEARCH_QUERIES = [
  'mobile onboarding redesign',
  'customer interview findings',
  'pricing competitive analysis',
  'checkout bug triage',
  'quarterly roadmap priorities',
  'okr progress tracking',
  'launch readiness checklist',
  'retention and churn signals'
]
const SEARCH_ITERATIONS = 200

function synthDoc(i: number): string {
  // Multi-section, headed markdown -- same shape as eval/corpus/*.md, not a
  // single giant blob, since that's what real PM workspaces look like and
  // what the chunker/ranker actually have to handle.
  const topics = ['onboarding', 'pricing', 'retention', 'checkout', 'roadmap', 'okrs', 'interviews', 'launch']
  const topic = topics[i % topics.length]
  return `# Document ${i}: ${topic} notes

## Summary
This document covers ${topic} work item number ${i}, including background,
current status, and next steps relevant to the ${topic} workstream.

## Problem
Users report friction related to ${topic} in roughly a third of sessions.
The current flow for ${topic} was last revised several quarters ago and no
longer matches how the product has evolved since.

## Evidence
Interview notes from the past month repeatedly mention ${topic} as a pain
point. Support tickets tagged "${topic}" have grown steadily, and session
recordings show users pausing at the ${topic} step more than any other.

## Next steps
Prioritize a ${topic} redesign for the next planning cycle, validate with a
small cohort, and measure completion rate before and after the change.
`
}

async function withTiming<T>(label: string, fn: () => Promise<T> | T): Promise<{ result: T; ms: number }> {
  const start = performance.now()
  const result = await fn()
  const ms = performance.now() - start
  console.log(`${label}: ${ms.toFixed(1)}ms`)
  return { result, ms }
}

function percentile(samplesMs: number[], p: number): number {
  const sorted = [...samplesMs].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[idx]
}

async function main(): Promise<void> {
  const workspaceDir = mkdtempSync(join(tmpdir(), 'productos-bench-'))
  console.log(`Perf benchmark: ${DOC_COUNT} synthetic documents, workspace at ${workspaceDir}\n`)

  const docPaths: string[] = []
  for (let i = 0; i < DOC_COUNT; i++) {
    const p = join(workspaceDir, `doc-${i}.md`)
    writeFileSync(p, synthDoc(i), 'utf-8')
    docPaths.push(p)
  }

  const db = new WorkspaceDb(workspaceDir)

  // --- Indexing: the async extraction phase (file I/O + chunking) is
  // deliberately timed separately from the DB-write phase, since only the
  // latter is what a transaction-batching or pragma change could affect.
  const { result: prepared, ms: extractMs } = await withTiming('Extraction (read + chunk all docs)', async () => {
    const out: Array<{ path: string; chunks: Awaited<ReturnType<typeof extractAndChunk>> }> = []
    for (const p of docPaths) {
      out.push({ path: p, chunks: await extractAndChunk(p) })
    }
    return out
  })

  const totalChunks = prepared.reduce((sum, p) => sum + p.chunks.length, 0)
  console.log(`  (${totalChunks} chunks across ${prepared.length} docs)`)

  function writeOneDoc(path: string, chunks: Awaited<ReturnType<typeof extractAndChunk>>): void {
    db.upsertSource({
      id: path,
      path,
      relative_path: path,
      type: 'markdown',
      modified_time: Date.now(),
      status: 'indexed',
      last_indexed_time: Date.now(),
      error: null
    })
    db.replaceChunks(path, chunks)
  }

  // Variant A: one commit per doc -- exactly how Workspace.addSources()
  // calls indexOneFile today (each file's writes land in their own
  // autocommit/transaction).
  const { ms: unbatchedMs } = await withTiming('DB writes, one transaction per doc (current behavior)', () => {
    for (const { path, chunks } of prepared) writeOneDoc(path, chunks)
  })

  // Reset so variant B starts from the same empty state, not on top of A's rows.
  for (const { path } of prepared) {
    const row = db.getSourceByPath(path)
    if (row) db.deleteSource(row.id)
  }

  // Variant B: the whole batch in one outer transaction (nested as
  // savepoints under replaceChunks' own transaction).
  const { ms: batchedMs } = await withTiming('DB writes, one transaction for the whole batch', () => {
    db.transaction(() => {
      for (const { path, chunks } of prepared) writeOneDoc(path, chunks)
    })
  })

  const writeMs = batchedMs
  console.log(
    `\n  -> batching the whole add into one transaction is ${(unbatchedMs / batchedMs).toFixed(1)}x faster here`
  )

  console.log(`\nIndexing total (batched): ${(extractMs + writeMs).toFixed(1)}ms for ${DOC_COUNT} docs`)
  console.log(`  extraction: ${((extractMs / DOC_COUNT)).toFixed(2)}ms/doc`)
  console.log(`  DB writes:  ${((writeMs / DOC_COUNT)).toFixed(2)}ms/doc`)

  // --- Search latency
  const searchSamplesMs: number[] = []
  for (let i = 0; i < SEARCH_ITERATIONS; i++) {
    const query = SEARCH_QUERIES[i % SEARCH_QUERIES.length]
    const start = performance.now()
    db.search(query, 10)
    searchSamplesMs.push(performance.now() - start)
  }
  console.log(`\nSearch latency over ${SEARCH_ITERATIONS} queries against ${totalChunks} indexed chunks:`)
  console.log(`  p50: ${percentile(searchSamplesMs, 50).toFixed(2)}ms`)
  console.log(`  p95: ${percentile(searchSamplesMs, 95).toFixed(2)}ms`)
  console.log(`  max: ${Math.max(...searchSamplesMs).toFixed(2)}ms`)

  db.close()
  rmSync(workspaceDir, { recursive: true, force: true })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
