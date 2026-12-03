// Retrieval evaluation harness.
//
// Indexes eval/corpus/ into a throwaway workspace using the same code path
// the app uses (extractAndChunk + WorkspaceDb), runs every query in
// eval/queries.ts against WorkspaceDb.search, and scores how well the
// ranking surfaces the expected source file.
//
// Run with: npm run eval:retrieval
//
// This exists so a retrieval change (chunking, ranking, query sanitization)
// gets compared against a fixed, versioned set of queries instead of "feels
// right" — see decisions/0004-retrieval-evaluation.md.

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkspaceDb } from '../src/main/db'
import { classifyType, extractAndChunk } from '../src/main/indexer'
import { NEGATIVE_QUERIES, QUERIES } from './queries'

const CORPUS_DIR = join(__dirname, 'corpus')
const TOP_K = 5
// Ranks beyond this don't count toward MRR; a result a user would never
// scroll to is no better than not finding it at all.
const MRR_RANK_CUTOFF = 10
// Baseline captured when this harness was built (see decisions/0004). CI
// fails if a retrieval change drops recall below this without the
// threshold being deliberately revisited.
const RECALL_TARGET = 0.8

async function buildEvalWorkspace(): Promise<{ db: WorkspaceDb; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'productos-eval-'))
  const db = new WorkspaceDb(dir)
  const files = readdirSync(CORPUS_DIR).filter((f) => f.endsWith('.md') || f.endsWith('.pdf'))
  for (const file of files) {
    const path = join(CORPUS_DIR, file)
    const sourceId = randomUUID()
    const mtime = statSync(path).mtimeMs
    db.upsertSource({
      id: sourceId,
      path,
      relative_path: file,
      type: classifyType(path),
      modified_time: mtime,
      status: 'indexed',
      last_indexed_time: Date.now(),
      error: null
    })
    const chunks = await extractAndChunk(path)
    db.replaceChunks(
      sourceId,
      chunks.map((c) => ({ id: c.id, seq: c.seq, location: c.location, text: c.text }))
    )
  }
  return { db, dir }
}

function main(): void {
  void (async () => {
    const { db, dir } = await buildEvalWorkspace()
    try {
      let hits = 0
      let reciprocalRankSum = 0
      let sectionChecks = 0
      let sectionHits = 0
      const failures: string[] = []
      const sectionMisses: string[] = []

      for (const q of QUERIES) {
        const results = db.search(q.query, MRR_RANK_CUTOFF)
        const rank = results.findIndex((r) => q.expectedFiles.includes(r.relative_path))
        const found = rank !== -1 && rank < TOP_K

        if (found) {
          hits++
        } else {
          failures.push(
            `  [${q.id}] "${q.query}" -> expected one of [${q.expectedFiles.join(', ')}], ` +
              `got top-${TOP_K}: [${results.slice(0, TOP_K).map((r) => r.relative_path).join(', ') || 'none'}]` +
              (q.notes ? ` (note: ${q.notes})` : '')
          )
        }
        if (rank !== -1) reciprocalRankSum += 1 / (rank + 1)

        // Section-level check: among queries that name a specific heading,
        // did the *first* matching-file result land in that section? A file
        // hit with the wrong section still shows the user an irrelevant
        // excerpt, so this is tracked separately from file-level recall.
        if (found && q.expectedLocationContains) {
          sectionChecks++
          const hit = results[rank]
          const locationOk = (hit.location ?? '').toLowerCase().includes(q.expectedLocationContains.toLowerCase())
          if (locationOk) {
            sectionHits++
          } else {
            sectionMisses.push(
              `  [${q.id}] "${q.query}" -> right file, wrong section: expected heading containing ` +
                `"${q.expectedLocationContains}", got "${hit.location ?? '(no heading)'}"`
            )
          }
        }
      }

      const recallAtK = hits / QUERIES.length
      const mrr = reciprocalRankSum / QUERIES.length
      const sectionAccuracy = sectionChecks > 0 ? sectionHits / sectionChecks : null

      console.log(`Retrieval eval: ${QUERIES.length} queries, top-${TOP_K} cutoff`)
      console.log(`  Recall@${TOP_K}: ${(recallAtK * 100).toFixed(1)}% (${hits}/${QUERIES.length})`)
      console.log(`  MRR (cutoff ${MRR_RANK_CUTOFF}): ${mrr.toFixed(3)}`)
      if (sectionAccuracy !== null) {
        console.log(
          `  Section accuracy: ${(sectionAccuracy * 100).toFixed(1)}% (${sectionHits}/${sectionChecks}, ` +
            `right file + right heading)`
        )
      }

      if (failures.length > 0) {
        console.log(`\nFile-level misses:`)
        for (const f of failures) console.log(f)
      }
      if (sectionMisses.length > 0) {
        console.log(`\nSection-level misses (right file, wrong heading):`)
        for (const m of sectionMisses) console.log(m)
      }

      // Not scored against recall/MRR (there's no correct file to recall) —
      // reported so a drop in top-1 score, or a surprising top hit, is
      // visible rather than silently returned to a user's ContextPicker.
      // See the comment above NEGATIVE_QUERIES in queries.ts.
      if (NEGATIVE_QUERIES.length > 0) {
        console.log(`\nUnanswerable queries (${NEGATIVE_QUERIES.length}, not scored — for manual review):`)
        for (const q of NEGATIVE_QUERIES) {
          const results = db.search(q.query, 1)
          const top = results[0]
          console.log(
            `  [${q.id}] "${q.query}" -> top result: ` +
              (top
                ? `${top.relative_path} (score ${top.score.toFixed(3)}, section "${top.location ?? '(none)'}")`
                : 'none') +
              (q.notes ? ` (note: ${q.notes})` : '')
          )
        }
      }

      if (recallAtK < RECALL_TARGET) {
        console.error(
          `\nFAIL: Recall@${TOP_K} ${(recallAtK * 100).toFixed(1)}% is below the ${(
            RECALL_TARGET * 100
          ).toFixed(0)}% target.`
        )
        process.exitCode = 1
      } else {
        console.log(`\nPASS: Recall@${TOP_K} meets the ${(RECALL_TARGET * 100).toFixed(0)}% target.`)
      }
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })()
}

main()
