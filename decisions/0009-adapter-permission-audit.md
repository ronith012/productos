# 0009 — New adapters don't bypass permission, disclosure, or deletion

## Context

Phase 4's third acceptance criterion: "New source/provider adapters cannot
bypass permission, disclosure, and deletion behavior." Since Phase 2, this
session has added one new source adapter (PDF, `decisions/0005`) and one new
provider adapter (OpenAI, `decisions/0007`). Neither addition was checked
against this specific criterion at the time — `0005` verified parsing
correctness and packaging safety; `0007` verified the provider contract and
key isolation. This closes the gap: an explicit audit of both against
permission, disclosure, and deletion, the three behaviors the criterion
names.

## Audit

### Permission — no AI call fires without an explicit user action

Grepped every caller of `provider.complete()`: it's only reachable through
`Workspace.ask()` and `Workspace.generateArtifact()` in `workspace.ts`,
which are only reachable through the `ai:ask` and `artifacts:generate` IPC
handlers in `main/index.ts`, which are only called from `ChatPanel.tsx`'s
"Ask" button and `ArtifactsPanel.tsx`'s "Generate" button. There is no
timer, interval, or background trigger anywhere in `src/main` (checked for
`setInterval`/`setTimeout`) that could fire either path. This holds exactly
as true for the OpenAI adapter as for Anthropic's — adding a provider never
touches these call sites, by the design `decisions/0007` set out to prove.

### Disclosure — PRIVACY.md matches what the code actually sends

`PRIVACY.md`'s "What can leave your device, and when" section already names
both providers and states the mechanism (explicitly-selected excerpts only,
via Chat/Artifacts) without being provider-specific — correct, since both
adapters are fed the exact same evidence list from the exact same call
sites and neither adds anything of its own to the outbound payload. The PDF
addition needed no disclosure change: it's a source type, not a data flow,
and `PRIVACY.md`'s "source files never leave your device" claim already
covers it the same as `.md`/`.txt`.

### Deletion — removing a PDF source actually deletes its index content

This was the one claim not previously exercised directly. `db.ts`'s
`deleteSource()` deletes by `source_id` with no type-specific branching, so
it was very likely already correct for PDF, but "very likely" isn't the bar
this criterion sets. Ran an ad hoc script (not committed, same
`require.cache` electron-stub technique as `decisions/0006`/`0007`) against
the real `Workspace` class and the PDF fixture in `eval/corpus/`:

1. Added `launch-readiness.pdf` as a source — indexed with 2 chunks. PASS
2. Confirmed it's searchable (`search('launch readiness')` returns a hit
   against that source). PASS
3. Called `removeSource()` — confirmed `listSources()` returns zero sources.
   PASS
4. Re-ran the same search — confirmed zero hits, i.e. the chunks are
   actually gone from `chunks`/`chunks_fts`, not just the source record.
   PASS

For provider key deletion: already covered by `decisions/0007`'s
verification (switching providers and clearing a key only ever affects that
provider's own stored key, never another's).

## Decision

No code changes. This is an audit, not a feature — the criterion held for
both new adapters, and is now evidenced rather than assumed. If a future
source or provider adapter is added, re-run the same three checks
(permission: trace `.complete()`/new-adapter call sites back to an explicit
user action; disclosure: confirm `PRIVACY.md` still describes the actual
payload; deletion: exercise removal end-to-end against the real index/key
store) before considering it done.
