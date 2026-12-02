# 0008 — Local embeddings: not yet justified

## Context

Phase 4 lists "optional local embeddings if benchmarked beneficial" —
explicitly conditional, not a default-yes item. Retrieval today is plain
SQLite FTS5 with BM25 ranking (`src/main/db.ts`), with no semantic/embedding
layer. `decisions/0004-retrieval-evaluation.md` built the harness this
decision needs to actually answer the "if benchmarked beneficial" question,
rather than guessing.

## Decision

**Do not implement local embeddings now.** The retrieval eval's current
baseline (`npm run eval:retrieval`, 17 queries over the eval corpus,
including the PDF added in `decisions/0005-pdf-extraction.md`):

```
Recall@5: 100.0% (17/17)
MRR (cutoff 10): 1.000
Section accuracy: 92.9% (13/14, right file + right heading)
```

BM25 is already finding the right file 100% of the time and the right
section 92.9% of the time on this corpus. Adding an embedding layer — which
means bundling a model, running inference locally (an additional
native/WASM dependency and packaging surface, the same category of risk
`decisions/0005-pdf-extraction.md` deliberately avoided for PDF parsing),
and keeping a second index in sync with FTS5 — is real, ongoing cost. The
spec's own phrasing ("if benchmarked beneficial") puts the burden of proof
on embeddings to justify that cost, not on BM25 to justify staying. At this
score, embeddings have nothing to prove themselves against: there is no
headroom problem for them to fix.

### The one real gap doesn't call for embeddings either

The single known miss (`decisions/0004`, "onboarding-problem" query landing
on **Non-goals** instead of **Problem**) is a BM25 length-normalization
artifact: a short chunk sharing the document title's terms out-ranks a
longer, more relevant chunk. `decisions/0004` listed "revisit once local
embeddings are evaluated" as one of several remediation options — this
decision replaces that framing. Embeddings would likely fix this specific
case (semantic similarity doesn't share BM25's term-frequency sensitivity),
but it's a single section-level miss on a 14-query sample, not a pattern
that justifies a new subsystem. The cheaper, already-identified fixes —
down-weighting the title-prefix contribution, or tie-breaking same-file
candidates by position — are the right next step *if* this is revisited,
because they fix the actual mechanism (title terms dominating a short
chunk's score) rather than routing around it with a different ranking
algorithm entirely.

### What would change this decision

Re-run `npm run eval:retrieval` whenever the corpus or query set grows
closer to real multi-workspace usage (the current corpus is six synthetic
documents — deliberately representative of structure, not of scale or
topical overlap). Revisit local embeddings specifically if:

- Recall@5 or section accuracy drops meaningfully on a larger, more
  topically-overlapping corpus (BM25's weakness is exactly topic overlap
  between documents, which this corpus doesn't yet stress), or
- real workspace usage surfaces queries that FTS5's keyword/prefix matching
  structurally can't serve — e.g. a question phrased with no vocabulary
  overlap with the source text at all (true paraphrase, not just
  paraphrase that still shares key nouns, which is already most of
  `eval/queries.ts`).

Either of those would be evidence the harness surfaces, not a hunch — which
is the whole point of having built it before this decision.

## Verification

No code changed. `npm run eval:retrieval` re-run to confirm the baseline
quoted above is current (unchanged from `decisions/0007`'s build).

## Status

Closed for now as "evaluated, not justified" rather than left silently
undone. This is the Phase 4 spec item being satisfied by its own stated
condition failing to hold — not a deferral.
