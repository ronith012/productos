# 0011 — Performance work: a benchmark harness, and the O(N²) bug it found

## Context

Phase 4 lists "performance work" as a deliverable, with no specific target
— there was no profiling data to act on, and no user-reported slowness
(there's no telemetry, by design — see `PRIVACY.md`). Rather than guess at
what might be slow, this follows the same approach `decisions/0004` and
`decisions/0008` already established for retrieval: build a benchmark,
measure, and let the numbers decide what (if anything) needs fixing.

## What was built

`bench/`, a standalone harness parallel to `eval/`:

- **`bench/perf-benchmark.ts`** — generates `BENCH_DOC_COUNT` (default 500)
  synthetic multi-section markdown documents, indexes them through the real
  `WorkspaceDb`/`extractAndChunk` code path (same principle as the
  retrieval eval: exercise the real implementation, not a reimplementation),
  and reports indexing time (extraction vs. DB-write phases, separately)
  and search latency (p50/p95/max over 200 queries). Run via
  `npm run bench:perf`, or `BENCH_DOC_COUNT=5000 npm run bench:perf` for a
  larger corpus.
- **`scripts/launch-under-electron.cjs`** — the `ELECTRON_RUN_AS_NODE`
  launcher `eval/run-eval.cjs` already needed (for the same
  `better-sqlite3` native-ABI reason as `decisions/0004`), pulled out so
  `bench/run-bench.cjs` could reuse it instead of duplicating it.
- Not wired into CI. Unlike the retrieval eval, this isn't a pass/fail gate
  — there's no agreed performance target to gate on, and a wall-clock
  benchmark on a shared CI runner is a flaky thing to assert hard numbers
  against. It's a tool to run deliberately when touching the indexing or
  search path, not a required check on every push.

## What it found

At the default 500 docs, indexing looked fine (~100ms). Scaling
`BENCH_DOC_COUNT` up exposed a real problem:

| docs | chunks | DB-write time (old schema) | ms/doc |
|---|---|---|---|
| 500 | 2,000 | 125ms | 0.25 |
| 5,000 | 20,000 | 5,421ms | 1.08 |
| (scaling) | 10x more docs | **43x** more time | — |

That's not linear scaling — it's quadratic. The cause: `chunks_fts` (the
FTS5 virtual table) stored `source_id` as an `UNINDEXED` column, and both
`replaceChunks()` and `deleteSource()` ran `DELETE FROM chunks_fts WHERE
source_id = ?` on every single source added or updated. FTS5 can only
filter an `UNINDEXED` column with a full table scan — there's no secondary
index for it, unlike a normal SQLite table. Confirmed directly: a no-op
delete-by-`source_id` against an otherwise-empty match took 0.34ms at
1,000 existing rows and 10.67ms at 40,000 — a near-linear-in-table-size
cost, repeated once per source, which sums to O(N²) over a bulk add of N
sources. This is exactly the kind of workload Phase 4's "richer document
formats" and the spec's core "import your product materials" use case
produce — a user pointing ProductOS at an existing folder of hundreds or
thousands of files on first use, not a handful of files one at a time.

There was also a pre-existing, inert bug alongside it:
`deleteSource()`'s first statement —
`this.db.exec('DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE source_id = ?)')`
— used `.exec()`, which doesn't support parameter binding, so the `?` was
never bound to anything. SQLite treats an unbound parameter as `NULL`, and
`source_id = NULL` never matches, so this line silently deleted zero rows,
every time, since it was written. Harmless only because the very next line
did the real (just slow) deletion. Removed along with the rest of the old
delete logic below.

## Decision

**Fixed the root cause**, not the symptom: redefined `chunks_fts` as an
FTS5 external-content table (`content='chunks', content_rowid='rowid'`),
indexing only the `text` column — `chunk_id`, `source_id`, and `location`
are no longer duplicated into the fts index at all; a search result reads
them back by joining `chunks_fts` to `chunks` via `rowid` (an O(1)-ish
lookup, not a scan). Three triggers (`chunks_ai`/`chunks_ad`/`chunks_au`)
keep `chunks_fts` in sync with `chunks` automatically on insert/delete/
update, including through the existing `ON DELETE CASCADE` from `sources`.
`replaceChunks()` and `deleteSource()` now only ever touch `chunks` and
`sources` directly — no manual `chunks_fts` bookkeeping, and no more
hand-maintained second copy of each row to keep correctly in sync (a
`decisions/0004`-style "altitude" fix: removing the mechanism that could
go quadratic, rather than batching around it).

**Result**, same benchmark, same machine:

| docs | chunks | DB-write time (new schema) | ms/doc | vs. old |
|---|---|---|---|---|
| 500 | 2,000 | 88ms | 0.18 | ~1.4x |
| 5,000 | 20,000 | 1,096ms | 0.22 | **4.9x** |
| 20,000 | 80,000 | 5,308ms | 0.27 | (old wasn't tested this high) |

Per-doc cost is now roughly flat as the corpus grows (0.18→0.27ms/doc from
500 to 20,000 docs) instead of growing with table size — confirming linear
scaling replaced the quadratic one.

**Also added:** `synchronous = NORMAL` (was the SQLite/better-sqlite3
default of `FULL`) on the WAL-mode connection. Measured in isolation before
finding the real bug, it made no measurable difference on this machine —
included anyway since it's the standard, well-understood pairing for a
WAL-mode database that's explicitly a disposable, rebuildable cache (see
`PRIVACY.md`), where the small extra durability `FULL` buys isn't worth
anything here.

**Schema migration:** bumped to schema version 2, tracked via SQLite's
built-in `PRAGMA user_version`. On open, if the on-disk version doesn't
match, `WorkspaceDb` deletes the `.sqlite`/`-wal`/`-shm` files and starts
fresh — no row-level migration, because this file is specifically
documented as a disposable cache, and `Workspace.open()` already
re-indexes from `sources.json` whenever `listSources()` comes back empty
(`decisions/0006`'s `rebuildIndexFromManifest`), which a version-triggered
wipe naturally satisfies. A real v0.1.0 installation hitting this will
silently and correctly re-index on first open after upgrading — no user
action needed, no data loss (source files are never touched).

**Not done:** batching a whole bulk `addSources`/`rescan` call into one
SQL transaction instead of one per file. Measured as an further, separate
option (`WorkspaceDb.transaction()`, added and exercised by the benchmark
for comparison) — it gives an additional ~1.2–1.7x on top of the schema
fix, growing with corpus size. Not applied to production code because it
needs restructuring `Workspace.addSources()`/`rescan()` into a clearly-
separated async-extraction-then-sync-write shape (better-sqlite3
transactions must run a synchronous callback to completion, and
`extractAndChunk` is async), which is a real refactor with its own risk of
behavioral regression in per-file error handling — not justified by the
numbers now that the O(N²) problem (the actual user-facing risk) is gone.
Left as an option, not a TODO: revisit only if a future benchmark run at a
realistic scale shows it's still worth the risk.

## Verification

- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all
  pass unchanged (identical 100% Recall@5 / 92.9% section accuracy
  baseline) — the schema change is purely internal to `db.ts`; nothing
  about ranking or chunking changed.
- `npm run dist:mac` built a real `.dmg` on both architectures
  successfully (no change to native-dependency bundling; `better-sqlite3`
  was already there).
- Ran `npm run bench:perf` at 500 / 5,000 / 20,000 docs confirming the
  linear-not-quadratic result above.
- Wrote an ad hoc migration test (not committed, same `require.cache`
  technique as earlier decisions): hand-built a v1-schema `index.sqlite`
  with real rows and `user_version` left at its default 0, then opened it
  with the current `WorkspaceDb` — confirmed it doesn't throw, confirms
  the stale rows are gone (migrated to an empty v2 schema), and confirmed
  the new schema is fully functional (index + search) immediately
  afterward. All 3 checks passed.
- Re-ran the exact PDF index→search→`removeSource`→search-again check from
  `decisions/0009` against the new schema — all 4 checks still passed,
  confirming the trigger-based `chunks_fts` cleanup is correct, not just
  fast.

## Open follow-up

- Search latency itself grows with corpus size (p95 went from ~1ms at
  2,000 chunks to ~40ms at 80,000 chunks in the same benchmark run) —
  expected for OR'd prefix-matched FTS5 terms over a larger vocabulary, not
  a bug, and still well within acceptable UI latency at the sizes tested.
  Not a Phase 4 target; worth a glance if a much larger real workspace
  shows otherwise.
- The transaction-batching option described above, if a future benchmark
  at realistic scale justifies the refactor risk.
