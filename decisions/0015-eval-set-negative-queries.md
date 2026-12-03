# 0015 — Extend the retrieval eval set with unanswerable queries

## Context

The OODA validation of ProductOS as a startup (this session) called for
"building the curated eval set" needed to check the MVP success measure of
an 80% relevant/attributed source rate. Investigating before building found
that `eval/` (`decisions/0004-retrieval-evaluation.md`) already *is* that
eval set: six realistic PM documents, 15 hand-written queries, scored for
Recall@5, MRR, and section accuracy, gated in CI at an 80% Recall@5 target.
Rebuilding it from scratch would have been redundant busywork.

What it didn't cover: every query in it is answerable by some corpus
document. Nothing checked what the retriever does with a question the
workspace genuinely has no answer to — the retrieval-side precondition for
the MVP's "users can detect unsupported answers" measure. Since `ask()` and
`generateArtifact()` only ever see the chunk ids the user explicitly selects
via `ContextPicker` (`decisions/0002-grounded-ai-loop.md`), a user can only
be misled into citing an irrelevant source if the retriever handed them one
with unwarranted confidence in the first place.

## Decision

Added `NEGATIVE_QUERIES` to `eval/queries.ts`: five questions answered by no
document in the corpus (parental leave, on-call rotation, runway, marketing
budget, legal contract terms). `eval/run-retrieval-eval.ts` reports each
one's top-1 result and raw BM25 score separately, under its own heading,
and does **not** count them toward Recall@5/MRR/pass-fail — there is no
correct file to recall, so scoring them as misses would be meaningless.

## Finding

SQLite FTS5's `bm25()` has no confidence threshold — it always returns its
best available keyword overlap, however weak. For all five negative
queries it still surfaces a top result, at scores in the -2.8 to -4.1
range (bm25: more negative is a better match). That's measurably weaker
than a typical on-topic hit in this corpus, but nothing in `db.ts` or the
`ContextPicker` currently surfaces that weakness to the user — a result is
a result, with no visual distinction for "this is a stretch." A user
building context for the "parental leave" question above could still be
handed `customer-interview-notes-oct.md` without appreciating how little
the match actually means.

## Not done here (deliberately out of scope)

- **No score-threshold cutoff was added to retrieval or the UI.** That's a
  product decision (what threshold, what the UI shows below it) that
  deserves its own review, not a side effect of extending an eval set.
  This decision documents the gap; it doesn't close it.
- **No automated test of the AI-answer layer.** Whether the model actually
  says "I don't have enough information" instead of fabricating an answer
  needs a live provider call, which this harness (and this assistant) can't
  make — see `decisions/0002`'s "not yet done" list. That half of the MVP's
  "detect unsupported answers" measure is covered by Task 5 of the Phase 0
  PM test plan instead, where a human moderator watches a real model call.

## Verification

`npm run eval:retrieval`: Recall@5 100% (17/17), MRR 1.000, section accuracy
92.9% (13/14) — all unchanged from the `decisions/0004` baseline, since no
existing query or corpus document changed; the 5 new negative queries are
reported separately and don't factor into these numbers. `npm run typecheck`
and `npm test` (42/42) pass unchanged.
