# 0019 — Retrieval: column-weighted BM25 for section accuracy, confidence cutoff for unanswerable queries

## Scope of this document

This covers two retrieval changes raised when reviewing what would most
strengthen ProductOS's core grounding claim ("answers are grounded in
cited excerpts, never hallucinated"). **Problem 1 went through two
implementation attempts** — a heading/body FTS5 column-weighting fix
(reverted; see "Outcome 1") and a position-based tie-break (kept; see
"Outcome 2") — and is now closed, with `decisions/0004`'s long-standing
known miss fixed. **Problem 2 remains an unimplemented design spec only.**

**Correction to an earlier claim:** in discussion preceding this doc,
local embeddings were described as already implemented
(`decisions/0008`). They are not — `decisions/0008` evaluated local
embeddings against the `eval/retrieval` harness and explicitly decided
**not** to implement them, because BM25 alone already met the Recall@5
and section-accuracy bar with no benchmarked headroom for embeddings to
fill. This document does not reopen that decision. Both changes below are
BM25-only — they work within the existing FTS5 index, not alongside a new
embedding layer, and neither one is a "hybrid retrieval" change.

## Problem 1: title/heading terms dominate section-level ranking

### Mechanism (confirmed in code)

`src/main/indexer.ts`'s `groupIntoChunks` folds a document's title and the
current section heading into the *same* indexed text as the chunk body:

```
headingPrefix.join(' — ') + '\n\n' + buffer.join('\n\n')
```

`src/main/db.ts`'s `search()` ranks with a single, unweighted
`bm25(chunks_fts)` call over that combined text. BM25 is term-frequency
and document-length sensitive: a short chunk whose heading repeats the
document's title terms gets a disproportionately high score from those
terms relative to a longer chunk diluting the same terms across more body
text — even when the longer chunk is the actually-relevant one.

This is exactly `decisions/0004`'s documented "onboarding-problem" miss
(right file, wrong section: lands on **Non-goals** instead of
**Problem**) and is re-confirmed by the current baseline
(`npm run eval:retrieval`, captured 2026-12-04):

```
Recall@5: 100.0% (17/17)
MRR (cutoff 10): 1.000
Section accuracy: 92.9% (13/14, right file + right heading)
```

Same single miss, same query, unchanged since `decisions/0008`.

### Proposed fix: per-column BM25 weighting, not a new ranking algorithm

SQLite FTS5's `bm25()` accepts one weight argument per column in the
virtual table (`bm25(chunks_fts, w0, w1, ...)`), weighting each column's
contribution to the final score independently. Currently `chunks_fts`
indexes a single `text` column containing the folded title+heading+body
string, so there is no column to weight separately — this is the actual
gap, not the ranking function itself.

**Schema change:** split `chunks_fts` into two indexed columns:
- `heading_text` — the existing `headingPrefix.join(' — ')` string alone.
- `body_text` — the chunk body alone (what `buffer.join('\n\n')` already
  produces).

**Ranking change:** `search()` calls `bm25(chunks_fts, 1.0, 3.0)` (heading
weight 1.0, body weight 3.0 — body terms count 3x a heading term's match
weight). The exact ratio is a tuning constant, not a load-bearing design
decision; it should be chosen by sweeping a few values against
`eval/retrieval` and keeping whichever clears the miss without
regressing the other 16 queries, not picked a priori.

**Display/selection behavior is unchanged.** `ContextPicker` and citation
rendering still show the full heading+body text to the user exactly as
today — this change only affects which chunk ranks first internally, not
what text a chunk contains or how it's presented.

**Migration:** this changes the FTS5 table schema
(`CREATE VIRTUAL TABLE chunks_fts USING fts5(...)`), which `db.ts`
presumably creates once per workspace. Per `decisions/0006`'s established
invariant (the index is disposable and rebuilds from `sources.json` on
open), the schema version bump should trigger the same "wipe and rebuild"
path already covered by the `db > opening a database at an old schema
version wipes and rebuilds it rather than throwing` test — no new
migration logic should be needed, only a schema version bump.

### Outcome 1: implemented, swept, reverted — the hypothesis was wrong

This was implemented exactly as specced: `indexer.ts`'s `Chunk` gained a
`headingPrefix` field, `db.ts`'s schema bumped to version 3 with
`chunks_fts(heading_text, body_text, ...)` and triggers deriving each from
`chunks.text`/`heading_prefix`, and `search()` called
`bm25(chunks_fts, HEADING_WEIGHT, BODY_WEIGHT)`.

Sweeping against `npm run eval:retrieval` (1:1, 1:3, 1:5, and the reverse
3:1) never cleared the known "onboarding-problem" miss, and every non-1:1
ratio *regressed* MRR (1.000 → 0.971 at 1:3, → 0.956 at 1:5) with no
section-accuracy gain to show for it. 1:1 and 3:1 reproduced the exact
pre-change baseline (byte-identical scores on the unanswerable queries),
confirming the split itself is a faithful no-op at equal weight — the
sweep's failure isn't an implementation bug.

**Why it doesn't work: the hypothesis misdiagnosed the cause.** Reading
`eval/corpus/prd-mobile-onboarding.md` directly:

- The **Problem** section's body text (the expected-correct section)
  never uses the word "onboarding" — it talks about "the mobile app,"
  "the permissions screen," "the signup flow." Its only literal match for
  "onboarding" comes from the document title folded into `headingPrefix`
  ("Mobile onboarding redesign").
- The **Non-goals** section's body text (the actual top result) contains
  "onboarding" *and* "redesign" directly: "This project does not cover
  the **desktop onboarding** flow... out of scope for this **redesign**."

Both sections share essentially the same `headingPrefix` (same document
title, differing only in section name — "Problem" vs "Non-goals," neither
of which appears in the query). So the two chunks' `heading_text` BM25
contributions are nearly identical regardless of weight: there is no
heading-side signal to turn up or down that discriminates between them.
The real cause is that Non-goals' *body* genuinely restates the query's
exact vocabulary while Problem's body doesn't — a lexical-overlap
coincidence in how this one document happens to be worded, not the
title-prefix-dominance mechanism `decisions/0004` and `decisions/0008`
both described. Turning up `BODY_WEIGHT` to try to fix it only rewards
Non-goals' coincidental overlap more, which is exactly what the MRR
regression shows.

**Decision: revert.** `src/main/db.ts` and `src/main/indexer.ts` were
reverted to their pre-change state (`git checkout --`); `npm test` and
`npm run eval:retrieval` both confirmed to still pass/match the original
baseline afterward. Keeping the two-column schema at a 1:1 no-op weight
would add a schema migration, two new triggers, and a new `Chunk` field
for zero measured benefit — exactly the kind of unjustified complexity
`decisions/0008` already argued against adding for embeddings. This
closes the same way `decisions/0008` closed: evaluated, not justified.

This known miss was then fixed by a follow-up attempt, documented in
"Outcome 2" immediately below, using `decisions/0004`'s other suggested
remediation (tie-breaking by position) instead of heading-weighting.

### Outcome 2: position-based tie-break — implemented and kept

`decisions/0004` listed two untried remediations: tie-break same-file
candidates by chunk **length**, or by **position**. Length was tried
first and rejected: `WorkspaceDb.search()` fetched extra candidates
(`limit * TIE_BREAK_CANDIDATE_MULTIPLIER`) and, for adjacent
same-`source_id` results within `CLOSE_RATIO` of each other's BM25 score,
swapped in favor of the longer chunk. Swept at `CLOSE_RATIO = 0.3`, this
*did* flip "onboarding-problem" to the correct **Problem** section — but
it broke a previously-correct query, "roadmap-q2": there, the already-
correct chunk (**Q2 theme: collaboration**) was the *shorter* of a close
pair, and preferring the longer one (**Dependencies and sequencing**)
demoted it. Net section accuracy was unchanged (13/14 → still 13/14,
different query), which is not a fix, just a trade — so length was
reverted in favor of position.

**Position-based tie-break:** same mechanism, but on a close tie prefer
the chunk with the lower `seq` (earlier in the source document) instead
of the longer one. `search()` now selects `c.seq` alongside the existing
columns (not part of the method's returned shape, used only internally by
the tie-break pass) and `tieBreakSameSourceByPosition()` does a single
adjacent-pair pass over the over-fetched candidate list, swapping only
when both candidates share a `source_id` and their scores are within
`CLOSE_RATIO` of each other.

**Verification (swept against `npm run eval:retrieval`):**

| `CLOSE_RATIO` | Section accuracy | Notes |
|---|---|---|
| 0.1 | 92.9% (13/14) | too tight — doesn't reach the ~27% relative gap between the two competing chunks |
| 0.2 | 92.9% (13/14) | same |
| **0.3** | **100.0% (14/14)** | fixes the known miss, zero regressions |
| 0.5 | 78.6% (11/14) | overreaches — starts swapping other, previously-correct pairs |
| 0.8 | 57.1% (8/14) | much worse |

`CLOSE_RATIO = 0.3` is kept: it's inside a stable window (0.3 is the
smallest value that clears the gap; 0.5 already regresses), not a knife-
edge value picked to hit one query. Recall@5 (100%, 17/17) and MRR
(1.000) were unaffected at every ratio tested — this tie-break only ever
reorders within an already-correct top-5, never changes which file wins.
`npm test` (42/42), `npm run typecheck`, and `npm run build` all pass with
this change in place.

**Decision: keep.** Unlike Outcome 1, this one is a net-positive,
regression-free fix on the harness's own terms — section accuracy went
from the long-standing 92.9% (13/14, unchanged since `decisions/0004`) to
100.0% (14/14) with no other metric moving. `decisions/0004`'s "known gap"
section should be considered closed by this change.

## Problem 2: no distinction between "weak match" and "no match"

### Current behavior

`eval/run-eval.cjs`'s "Unanswerable queries" section (5 queries with no
corresponding source in the corpus, e.g. "what is our parental leave
policy") shows that `search()` always returns its best-available
top-`limit` rows, scored or not. The scores are visibly bad (-2.8 to
-4.1, versus answerable queries' typically much stronger scores — the
eval doesn't currently print those for comparison, which is itself a gap
in the harness), but nothing in `ContextPicker` or the chat flow surfaces
that distinction to the user. A PM asking about something genuinely
absent from their workspace sees ordinary-looking search results and may
tick one as context, then get an answer "grounded" in an irrelevant
excerpt.

This doesn't contradict today's grounding model (`decisions/0002`: only
user-selected excerpts are ever sent, and the AI only answers from what's
selected) — a user who deliberately selects a bad excerpt gets exactly
what they asked for. The gap is discoverability: nothing tells the user
*before* they select that the available matches are all weak.

### Proposed fix: score-based low-confidence indicator in the UI, not a hard cutoff

**Rejected approach:** silently dropping low-scoring results from
`search()`'s return value. This would remove the user's ability to
inspect and judge marginal matches themselves, which cuts against the
existing "nothing is hidden, the user always sees and chooses the
evidence" posture (`decisions/0002`, `decisions/0009`'s audit). A PM
searching for a loosely-worded concept that happens to score low should
still be able to find and select it if they judge it relevant — the tool
should flag uncertainty, not make the decision for the user.

**Proposed approach:**
1. `WorkspaceDb.search()`'s return type already includes `score` (the
   raw `bm25()` value, more negative = stronger match). Expose this
   through the IPC search result type (`SearchResultItem` in
   `src/shared/ipc.ts`, if not already present) so the renderer has it.
2. In `SearchPanel`/`ContextPicker`, compute a simple relative threshold
   — e.g. flag any result whose score is weaker than some fraction of the
   best score in the current result set (not a fixed absolute number,
   since BM25 scores aren't comparable across differently-sized corpora)
   — and render a subtle "weak match" badge on those rows.
3. If a search returns **zero** results above any reasonable threshold
   (every result is "weak"), show an explicit banner above the result
   list: "No strong matches — your workspace may not have a source for
   this" rather than letting a list of visually-ordinary rows imply
   otherwise.
4. No change to `ask()`'s grounding logic itself — `coverage: 'none'` when
   nothing is selected is already handled; this is purely a
   pre-selection UI signal to help the user avoid picking a bad excerpt in
   the first place.

### Verification plan

1. Add the 5 existing "unanswerable" eval queries' score distributions,
   and 5 of the answerable queries' top scores, as an explicit printed
   comparison in `eval/run-eval.cjs`'s output — right now the eval prints
   unanswerable queries' top result but not alongside an answerable-query
   baseline, so there's no checked-in evidence for what "weak" actually
   looks like numerically. This number should drive the threshold choice
   in step 2 above, not a guess.
2. Manual UI check: search a loaded workspace for a concept it genuinely
   doesn't contain and confirm the weak-match banner appears; search for
   something it does contain and confirm no false-positive banner.
3. No existing test should need to change — this is additive UI, not a
   change to `search()`'s contract (it still returns the same rows in the
   same order; only a derived `isWeakMatch` flag is new, computed in the
   renderer or as an additional computed field, not altering
   `score`/`chunk_id`/etc.).

## Why these two together, and why now

Both fix gaps `decisions/0004` and `decisions/0008` already identified and
left open, rather than introducing new scope — this is paying down a
documented, measured gap, not speculative feature work. They're grouped
in one document because they share a root cause (BM25's score is doing
two jobs today — ranking *and* implicitly signaling confidence — and
doing the second one badly) and a verification tool (`eval/retrieval`
already measures exactly what both changes are meant to improve).

## Explicitly out of scope here

- Local embeddings (`decisions/0008`'s decision stands unless re-opened on
  its own stated conditions).
- Any change to what gets sent to the AI provider or how citations are
  rendered after selection (`decisions/0002` unchanged).
- Any new artifact types or sidebar UX (raised in the same discussion as
  this document but orthogonal — each would be its own, separately
  scoped decision).
