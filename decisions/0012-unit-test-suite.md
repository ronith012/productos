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

**Follow-up, done same day:** `workspace.ts` and `secrets.ts` both import
`electron` (`app.getPath`, `safeStorage`) at module load, which is why they
were left out of the first pass above. Added `tests/workspace.test.ts`
covering `setSelectedProvider`/`listAvailableProviders`/`getProviderStatus`
and the per-provider API-key storage underneath them (4 cases), using the
same `require.cache` stub decisions/0007 and 0009's ad hoc scripts used —
now written once, committed, and reused instead of re-derived per check.
Written with `require()` throughout rather than `import`, specifically so
the stub installs in the exact textual order the file is written, before
`electron` is first required, with no transpiler import-hoisting to reason
about. Each test gets its own temp `userData` dir and busts
`workspace.ts`/`secrets.ts`'s own module-cache entries so settings don't
leak between tests.

**Also added:** `tests/ai-adapters.test.ts` (8 cases) for the two
`ProviderAdapter` implementations (`decisions/0007`), mocking
`globalThis.fetch` rather than needing any Electron stub -- neither
`anthropic.ts` nor `openai.ts` touches `electron`. Covers each adapter's
request shaping (API key placement, where the system prompt goes --
top-level for Anthropic, folded into `messages` for OpenAI -- `max_tokens`
defaulting), response parsing, and specifically the "never surface the API
key in an error" redaction both adapters' error handling promises in a
comment but had nothing checking.

**Also added:** `tests/workspace-lifecycle.test.ts` (7 cases), replicating
every check from `decisions/0006`'s ad hoc backup/restore verification
against the real `Workspace` class and real files on disk: create → add →
search; deleting `.product-ide/` and reopening auto-rebuilding the index
(the exact `PRIVACY.md` claim that script caught as false before the
`decisions/0006` fix); `exportToArchive` producing a zip with metadata/
manifest/artifacts and never the disposable cache; `importFromArchive`
restoring a workspace whose index auto-rebuilds and whose artifact
survives; both of `importFromArchive`'s refusals (non-empty destination,
destination that already has a workspace); and `removeSource`/`rescan`
dropping sources correctly. This is Phase 4's own acceptance criterion for
backup/export ("workspace migration and backup restore are exercised on
representative data") made a permanent, every-PR check instead of a
one-time verification that only decisions/0006's prose remembers.

**Also added:** `tests/adapter-permission-audit.test.ts` (4 cases), making
`decisions/0009`'s audit of Phase 4's third acceptance criterion
("new source/provider adapters cannot bypass permission, disclosure, and
deletion behavior") permanent and reusable for whatever adapter comes
next, not just the PDF/OpenAI pair it originally checked:

- **Permission** — greps every `src/main` file for `setInterval`/
  `setTimeout` (0009's method for proving no AI call can fire without an
  explicit user action) and asserts `provider.complete()` is only ever
  called from `workspace.ts`. Static checks, but they catch exactly the
  regression 0009 was guarding against: a future background sync/polling
  feature, or a new call site outside `ask()`/`generateArtifact()`.
- **Deletion** — the PDF source lifecycle 0009 ran as an ad hoc script
  against the real `eval/corpus/launch-readiness.pdf` fixture (add → index
  → search → `removeSource` → search again, confirming the chunks are
  actually gone from `chunks`/`chunks_fts`), now a real test against that
  same fixture.
- **Disclosure** — asserts `PRIVACY.md` names every provider
  `listProviders()` returns, so adding a provider without updating
  disclosure fails CI instead of silently drifting (0009 checked this by
  reading `PRIVACY.md` by hand).

## Verification

- `npm test` — all 38 cases pass; confirmed a failing assertion sets a
  non-zero exit code (the same `process.exitCode` mechanism
  `eval/run-retrieval-eval.ts` already relies on in CI today).
- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all
  pass unchanged.
- `.github/workflows/ci.yml` now runs `npm test` as its own step, before the
  retrieval eval and build.
