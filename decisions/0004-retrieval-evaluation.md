# 0004 — Retrieval evaluation harness

## Context

The spec's Phase 2 acceptance criteria called for retrieval to "meet the
initial relevance and citation targets or [have] gaps ... documented with a
remediation plan," and Phase 4 requires that "retrieval changes are
compared against a versioned evaluation set." Neither existed yet —
`decisions/0002-grounded-ai-loop.md` explicitly flagged this as an open
gap. Retrieval today is plain SQLite FTS5 with BM25 ranking and OR'd
prefix-matched terms (see `src/main/db.ts`); there is no semantic/embedding
layer, so what gets surfaced in the `ContextPicker` — and therefore what a
user can choose to send to the AI — depends entirely on this ranking.

## Decision

Built `eval/`, a standalone, versioned retrieval evaluation harness:

- **`eval/corpus/`** — six synthetic but realistic PM documents (a PRD,
  customer interview notes, a roadmap, competitive notes, a bug triage
  writeup, and an OKR doc), each with multiple headed sections, mirroring
  the structure real workspaces have.
- **`eval/queries.ts`** — 15 hand-written queries phrased the way a PM
  would actually ask, not copy-pasted from headings. Each names the
  expected source file and, where a query targets a specific section, the
  expected heading substring.
- **`eval/run-retrieval-eval.ts`** — indexes the corpus through the same
  `extractAndChunk` + `WorkspaceDb` code path the app uses (not a
  reimplementation), runs every query through `WorkspaceDb.search`, and
  reports:
  - **Recall@5** — did the right *file* appear in the top 5 results.
  - **MRR** (cutoff 10) — how highly the right file ranked when found.
  - **Section accuracy** — among queries that name a heading, did the
    *first* matching-file result land in the *right section*. This is
    the metric that actually stresses the ranker: most corpus documents
    only cover one topic, so file-level recall alone is close to trivial
    in a small corpus. Multi-section documents are where retrieval
    quality actually matters in this app.
- Exits non-zero if Recall@5 drops below an **80% target**, so a retrieval
  change that regresses ranking fails CI instead of being noticed later.
- Wired into `ci.yml` as a required step on every push/PR.

### Why run via Electron's Node, not system Node

`better-sqlite3` is a native addon rebuilt for Electron's Node ABI by
`postinstall` (`electron-builder install-app-deps`). Running the eval
directly under `tsx`/system Node throws a `NODE_MODULE_VERSION` mismatch.
`eval/run-eval.cjs` launches `tsx` under Electron itself via
`ELECTRON_RUN_AS_NODE=1` (spawned through Node's `child_process`, not shell
env-var syntax, so it works unmodified on `windows-latest` too), avoiding a
second native rebuild just to run this script.

## Baseline (captured when this harness was built)

```
Recall@5: 100.0% (15/15)
MRR (cutoff 10): 1.000
Section accuracy: 91.7% (11/12, right file + right heading)
```

### Known gap

One query — "why are we redesigning the mobile onboarding flow" (expects
the PRD's **Problem** section) — surfaces the **Non-goals** section
instead. Both chunks share the document title (folded into every chunk's
indexed text per `indexer.ts`'s heading-prefix behavior) and much of the
query's vocabulary ("onboarding", "redesign"); the Non-goals chunk is
shorter, so BM25's length normalization gives its shared terms a higher
relative weight than the same terms diluted across the longer Problem
chunk. The file-level result is still correct, so a user is not sent to
the wrong document, only initially shown a less relevant excerpt within it.

### Remediation options (not yet implemented)

- Down-weight the title-prefix contribution to BM25 scoring relative to
  the section body, so shared title terms don't dominate ranking between
  sections of the same document.
- Tie-break same-file candidates by chunk length or position when scores
  are close, rather than relying on BM25 alone.
- Revisit once local embeddings (a separate Phase 4 item) are evaluated —
  semantic similarity is less susceptible to this kind of term-frequency
  artifact than BM25.

This is tracked as a known, documented limitation rather than fixed now:
the harness's job in this change was to make gaps like this visible and
re-checkable, not to re-tune the ranker.

## How to extend this

Add a document to `eval/corpus/` and matching entries to `eval/queries.ts`;
run `npm run eval:retrieval` locally. Keep the mix of literal and
paraphrased queries — an eval set built only from exact heading text would
overstate retrieval quality.
