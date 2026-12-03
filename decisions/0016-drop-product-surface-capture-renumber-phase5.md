# 0016 — Drop Phase 5 (Product Surface Capture), renumber Team/Cloud to Phase 5

## Context

Per explicit user instruction: remove the old Phase 5 ("Product Surface
Capture" — product-page browser capture of third-party products) from
`product-specification.md`'s roadmap, and renumber the old Phase 6 ("Team
and cloud capabilities") to Phase 5.

## Decision

Edited `product-specification.md` section 9: deleted the old Phase 5
section in full (deliverables, acceptance criteria) and retitled the old
"Phase 6 — Team and cloud capabilities" header to "Phase 5". Its body
(potential deliverables, entry criteria) is unchanged.

Updated the one in-repo cross-reference to the old numbering,
`decisions/0006-backup-export.md`'s mention of "a future team/sync feature
(Phase 6)", to point at Phase 5 and note the renumbering.

**`decisions/0010-product-surface-capture-design.md` was left as-is.**
It's a design decision for the now-removed phase, not implementation code,
so there's nothing to roll back — but it's now a historical record of a
design for a feature no longer on the roadmap, not an active design doc.
Future readers should know not to treat it as current scope.

## Not done here

Renumbering is a roadmap edit, not a scope change to the phase's own
**entry criteria**, which I did not touch and which are still unmet:
"Demonstrated individual retention/value, clear demand from multiple
teams, operating-cost model, threat model, key recovery/conflict design,
and explicit privacy review." Specifically:

- No PM has used this tool yet (Phase 0's own 5-PM criterion is still
  open — see `decisions/0015`'s test plan, not yet run).
- No threat model exists for multi-user sync (the single-user threat
  model in `decisions/0009`'s audit doesn't cover shared-access attack
  surfaces).
- No key-recovery or conflict-resolution design exists.
- No operating-cost model exists — this phase is the first one that
  requires a hosted backend of any kind.

Proceeding straight to implementing encrypted sync / shared workspaces
would mean building backend infrastructure and a multi-user security
model for a feature with zero validated demand, on top of an MVP whose
own single-user validation hasn't run yet. This decision record exists to
make that gap explicit before any Phase 5 code gets written, not to argue
against ever doing Phase 5.
