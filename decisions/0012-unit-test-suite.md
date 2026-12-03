# 0012 — A real unit test suite for `db.ts` and `indexer.ts`

## Context

Section 9 of the spec's governance model says CI runs "the agreed automated
test suite" on every PR and release tag. Until now, that suite was just
`npm run eval:retrieval` (retrieval ranking only) plus a build/package step —
there was no automated regression coverage for the core indexing and storage
logic itself. Every check of that logic across `decisions/0005`, `0006`,
`0009`, and `0011` was a hand-written `tmp-test-*.cjs` script: created fresh,
run once, and deleted. That caught real bugs in the moment (0011's O(N²)
schema issue, for one), but none of those checks persist — a future change to
`db.ts` or `indexer.ts` has nothing re-running against it, and a regression
(e.g. `chunks_fts` falling out of sync again, or the schema-migration wipe
silently breaking) would only surface if someone happened to notice and
re-derive the same ad hoc script by hand.

## Decision

Added `tests/`, committed rather than ad hoc:

- **`tests/harness.ts`** — a hand-rolled `describe`/`test`/`runAll`, not a
  framework. Nothing here needs parallelism, watch mode, or snapshots;
  `eval/` and `bench/` are already small purpose-built scripts rather than a
  dependency, and this follows the same approach.
- **`tests/db.test.ts`** (9 cases) — covers `WorkspaceDb` directly:
  upsert/list ordering, upsert-by-path dedup, `replaceChunks` indexing and
  re-indexing (no duplicate accumulation), `deleteSource` cleanup (the exact
  "deleted source's text must stop matching `chunks_fts`" check that used to
  be a throwaway script in `decisions/0009`), `getChunksByIds` ordering,
  empty/punctuation-only query handling, `transaction()` batching, and —
  directly exercising `decisions/0011`'s fix — opening a database whose
  on-disk `user_version` is stale and confirming it's wiped, rebuilt, and
  fully functional rather than throwing.
- **`tests/indexer.test.ts`** (6 cases) — covers `extractAndChunk`:
  extension classification, markdown heading-based chunking with the title
  folded into chunk text, plain-text paragraph joining, chunk sequencing,
  mid-section overflow splitting at `MAX_CHUNK_CHARS`, and empty-document
  handling.
- **`tests/run-tests.ts`** / **`run-tests.cjs`** — same
  `ELECTRON_RUN_AS_NODE` launch as `eval/` and `bench/` (via the shared
  `scripts/launch-under-electron.cjs`), needed because `db.test.ts` touches
  `better-sqlite3`, a native module built for Electron's Node ABI.
- Wired into `package.json` (`npm test`) and into CI as its own step, run
  before the retrieval eval and the build.

**Scope, deliberately left out:** `workspace.ts` and `secrets.ts` both import
`electron` (`app.getPath`, `safeStorage`) at module load, so testing them
needs a fake `electron` module injected ahead of that import — the same
`require.cache` stub the deleted ad hoc scripts used, formalized into a
reusable test double. That's a reasonable next addition (provider selection
and API-key storage are exactly the kind of logic worth a permanent
regression check too), but it's a separate, slightly more involved piece of
plumbing than extending `db.test.ts`/`indexer.test.ts`, and `db.ts`/
`indexer.ts` are both higher-risk (actively changed this phase, no Electron
GUI dependency to fake) and lower-cost to cover well. Left as a follow-up,
not a gap papered over.

## Verification

- `npm test` — all 15 cases pass; confirmed a failing assertion sets a
  non-zero exit code (the same `process.exitCode` mechanism
  `eval/run-retrieval-eval.ts` already relies on in CI today).
- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all
  pass unchanged.
- `.github/workflows/ci.yml` now runs `npm test` as its own step, before the
  retrieval eval and build.
