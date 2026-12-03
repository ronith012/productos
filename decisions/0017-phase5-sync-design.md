# 0017 — Phase 5 (Team and cloud capabilities) design

## Scope of this document

This is a design document, not an implementation plan to execute
immediately. Per `decisions/0016`, Phase 5's entry criteria —
"demonstrated individual retention/value, clear demand from multiple
teams, operating-cost model, threat model, key recovery/conflict design,
and explicit privacy review" — are still unmet. Nothing here authorizes
writing sync/backend code; it exists so that when those criteria *are*
met, the design work doesn't start from zero. The spec says "do not begin
this phase by assuming a hosted backend is required" — this document
treats that as binding and evaluates a no-backend option first.

## What Phase 5 actually needs

From the spec's "potential deliverables": encrypted sync, shared
workspaces, source connectors, team permissions, organization controls.
The hard part, and the part every other item depends on, is **sync**:
once two people's local SQLite+files workspaces (`decisions/0001`'s
architecture) need to converge, everything else (permissions, org
controls) is a layer on top of however that convergence is solved.

## Candidate architectures

### A. User-supplied storage relay (no ProductOS-operated backend)

The client encrypts the workspace (reusing `decisions/0006`'s
backup/export archive format as the sync unit) and pushes/pulls it through
storage the *user* already controls — their own S3 bucket, a shared
folder (Dropbox/iCloud/a company file share), or git. ProductOS never
operates a server; it's a sync *client* against infrastructure the user
owns.

- **Pro:** No operating-cost model needed (closes one entry-criterion gap
  outright), no ProductOS-side data custody, smallest trust-boundary
  change from the current local-first posture, open-core-friendly (no
  proprietary backend to withhold).
- **Con:** Weak real-time collaboration (polling-based, not live), a
  conflict happens whenever two people edit while offline from each
  other, "shared workspace" setup is more manual for users than a hosted
  option would be.
- **Precedent in this codebase:** closest to how `decisions/0006`'s
  export/import already treats a workspace as a portable archive; this
  option is mostly "automate what a user could already do by hand with
  the existing export/import flow," which is a much smaller leap than
  building a new system.

### B. ProductOS-operated encrypted relay (hosted backend)

A thin relay service stores end-to-end-encrypted blobs (the server never
holds the key) and notifies peers of updates, closer to how a real-time
collaborative tool works.

- **Pro:** Live collaboration, simpler setup (no user-managed storage
  account needed), the actual ask behind "shared workspaces" for a team
  that wants this to just work.
- **Con:** Requires an operating-cost model and ongoing hosting liability
  that doesn't exist today for an open-source, local-first project;
  requires a real threat model for a system that now custodies encrypted
  data at rest and in transit for people who are not the repo's
  maintainer; is the most expensive option to build and the hardest to
  unwind if demand doesn't materialize.

### C. CRDT-based local-first sync (e.g., Automerge/Yjs-style)

Replace the current "files + SQLite index" model with CRDT documents that
merge automatically, synced over any transport (A or B).

- **Pro:** Solves conflict resolution structurally rather than by policy;
  the "local-first" principle (strategic principle #2) is arguably best
  served by this.
- **Con:** The single biggest architectural rewrite of the three — the
  spec's local-first/"files on disk" posture (`decisions/0001`,
  `decisions/0006`) assumes plain files a user can open in any other
  editor; CRDT documents generally aren't that. This would mean deciding
  whether source *content* stays as plain files (CRDTs only merge
  metadata/annotations on top) or whether the files themselves become
  CRDT-backed, which changes what "your files stay yours" means.

## Recommended direction (for when entry criteria are met)

**Start with A, keep B and C as explicit later options, not a ladder to
climb automatically.** Reasoning:

1. It's the only option that doesn't require a hosted backend or an
   operating-cost model to even prototype, which matches the spec's
   explicit instruction and lets most of the remaining entry criteria
   (threat model, key recovery, conflict design) be worked out and
   *tested* without also having to stand up infrastructure.
2. If demand clearly outgrows A (teams want live collaboration, not
   async merge), that's exactly the signal the entry criteria ask for
   before justifying B's cost and liability — B should be a response to
   demonstrated demand for what A can't do, not a default.
3. C is worth revisiting only if conflict resolution under A proves to be
   a recurring, serious pain point in practice — it's too large a rewrite
   to justify speculatively.

## Threat model (sketch — not a substitute for the explicit privacy
review the entry criteria require)

New attack surfaces that don't exist in the current single-user model
(`decisions/0009`'s audit covers single-user permission/disclosure/
deletion only):

- **Storage relay compromise (A):** the user's own bucket/folder is
  compromised — mitigated by client-side encryption before upload (the
  relay/bucket never sees plaintext), same posture as `decisions/0002`'s
  BYOK key handling: secrets/plaintext never leave the device unencrypted.
- **Shared-secret distribution:** how does a second team member get the
  decryption key without it passing through a channel ProductOS doesn't
  control (email, Slack)? This needs its own design — out-of-band key
  exchange (a user-read passphrase, a QR code, a one-time link) rather
  than ProductOS ever transmitting a key itself.
- **Revocation:** removing a team member's access to a shared workspace
  when the key itself was already handed to them is the same hard problem
  as DRM — realistically this means *rotating* the key and re-sharing
  with remaining members, not true revocation of already-distributed
  access. This needs to be stated honestly in-product, not implied away.
- **Malicious/compromised peer:** a shared workspace member could inject
  content designed to prompt-inject another member's AI calls
  (`decisions/0002`'s existing untrusted-evidence mitigation already
  treats all source content this way, so this extends an existing
  mitigation rather than needing a new one — worth confirming, not
  assuming).

## Key recovery / conflict design (sketch)

- **Key recovery:** no company-held master key (contradicts local-first
  principle #2) — likely a user-held recovery phrase, generated at
  workspace-sharing setup, that the user is responsible for storing. This
  needs explicit UI/UX design (where does a recovery phrase live, what
  happens if it's lost — honest answer is likely "that workspace's shared
  history is unrecoverable," which must be disclosed up front).
- **Conflict resolution (option A, async):** last-write-wins per source
  file is the simplest starting rule and matches how most file-sync tools
  (Dropbox, iCloud) already behave, so it would match user expectations
  rather than surprise them; SQLite index conflicts are not real conflicts
  since the index can always be rebuilt from source files
  (`decisions/0006`'s existing "index rebuilds from sources.json on open"
  behavior already establishes this invariant — team sync would do the
  same but reconciling file content from two sync'd copies, not just a
  missing local index).

## Operating cost model

Option A has none — this is one of its main advantages and should be
stated as a reason to prefer it, not just a side effect. If B is ever
pursued, before any implementation: per-workspace storage cost, bandwidth,
and a pricing/support model (free forever for an open-source single-user
tool is one thing; hosting other people's encrypted team data indefinitely
is a different commitment) all need to be decided — none of that is
sketched here because B isn't the recommended starting point.

## What's still missing before any Phase 5 implementation

This document narrows the design space; it does not close the entry
criteria. Still unmet, per `decisions/0016`:
- No demonstrated individual retention/value (Phase 0's PM validation
  hasn't run).
- No clear demand signal from multiple teams for *any* of this.
- No explicit privacy review (this document is a design sketch by an AI
  assistant, not that review).

The next real step toward Phase 5 is closing those, not writing sync code.
