# 0018 — Drop formal PM recruitment from the Phase 0 validation plan

## Context

The Phase 0 Validation Test Plan (a Claude Docs artifact, see
`decisions/0015`) was written assuming a formally recruited panel of five
target PMs: a dedicated "Recruitment and screening" section (target
profile, screening questions, sourcing, incentive, logistics) and a
separate "Recruiting" tab with an outreach draft and candidate tracker.

I have no access to the user's network, LinkedIn, contacts, or email, and
messaging real people on the user's behalf requires explicit per-recipient
approval. When asked to "recruit the 5 PMs," I could not literally do that.
Asked to clarify, the user's answer was explicit: **"Remove this
recruitment phase from the entire plan and update the plan."**

## Decision

Edited the artifact directly (not the git repo — this plan lives in Claude
Docs, at `https://claude.ai/artifact/EP6vhurtZL8wRjV4W8scBq`):

- Deleted the entire "Recruitment and screening" section from the main tab.
- Deleted the "Recruiting" tab (outreach draft + candidate tracker) in full.
- Rewrote the Objective, the acceptance-criterion probe, the Synthesis
  intro, and the Go criteria so the plan no longer assumes a fixed panel of
  five recruited PMs. It now scores whatever sessions actually run —
  "the acceptance criterion passes in the clear majority of sessions run"
  and "at least two independently-run sessions name the same task" —
  rather than hard thresholds phrased as "N of 5."

## What this means for Phase 0's acceptance criterion

The product spec's Phase 0 acceptance criterion was written in terms of a
five-PM panel. This plan no longer tries to formally recruit one, so **that
criterion, as originally worded, is not something this plan can close.**
The validation approach is now: run the scripted tasks with whoever
actually tries the workflow (the builder included), score each session on
the same measures, and treat the result as a real but informal signal —
not a substitute for a recruited-panel study if one is later judged
necessary.

## Not done here

- No change to `product-specification.md`'s Phase 0 acceptance criterion
  wording itself — this decision only changes how the *validation plan*
  approaches it, not the spec's own text.
- No outreach was performed, drafted-and-sent, or attempted at any point —
  the "Recruiting" tab was deleted, not executed.
