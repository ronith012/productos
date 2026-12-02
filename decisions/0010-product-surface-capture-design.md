# 0010 — Product Surface Capture: design, not implementation

## Context

Phase 5 ("Product Surface Capture") is marked in the spec as a **separate
security gate**, distinct from every phase so far. Its last acceptance
criterion is explicit: *"A security/privacy review and supported-product
terms review approve each authorization method before release."* Spec
item #11 (section 11, "Decisions to make before implementation") asks for
the access method, isolation model, token/session lifetime, allowed
navigation, and sensitive-data handling to be **decided before
implementation begins** — not worked out as the code is written.

This document is that decision. It contains **no implementation** and
authorizes none — no OAuth flow, no browser automation, no network access
to any third-party product. It exists so that a security/privacy reviewer
has something concrete to approve or reject, per the spec's own gate,
before any of this is built. Writing the capture mechanism itself without
that review happening first would defeat the point of the gate.

## Decision

### Access method: strict preference order

1. **First-party API or OAuth**, where the target product offers one.
   ProductOS requests the narrowest available read scope and stores the
   resulting token the same way it stores AI provider API keys today
   (`src/main/secrets.ts` — OS keychain via `safeStorage`, per-provider-id,
   never written into a workspace file). This is strictly preferred because
   it's the product's own sanctioned access path: no scraping, no fragile
   page-structure dependency, and the product's own terms already define
   what the token can and can't do.
2. **User-controlled browser capture**, only for products with no usable
   first-party access, and only after its own separate security/privacy
   review (the spec names this twice — once for Phase 5 generally, once
   implicitly by requiring review "before release" of *each* authorization
   method). This document specifies what that review needs to evaluate; it
   does not pre-approve it.

**Never:** ProductOS requests or stores a reusable password for any
product, under either path. This is a hard line, not a default — the spec
states it as an acceptance criterion, and "Decisions to make before
implementation" repeats it. If a product offers no OAuth/API and its
official login has no way to issue a scoped, revocable credential, that
product is out of scope for capture rather than a candidate for
password-based automation.

### Isolation model for browser capture

If and when the fallback path is pursued:

- Capture runs in its own browser session, isolated from the user's
  everyday browsing profile and cookies — never silently reusing an
  already-logged-in session the user didn't explicitly direct at this
  feature. The user authenticates *for this capture*, through the
  product's own login or official authorization service, inside that
  isolated session.
- The session/token is short-lived by default. ProductOS does not keep a
  capture session authenticated indefinitely in the background; a refresh
  (re-capturing pages later) re-authenticates rather than silently reusing
  a long-lived session, mirroring how the API-key path already has no
  implicit renewal.
- Navigation is hard-bounded to a **user-approved domain/path scope** and a
  **bounded page/depth limit**, decided explicitly before a capture run
  starts, not inferred from where the first page happens to link. A page
  outside the approved scope is never fetched, regardless of what's linked
  from an in-scope page.

### Treating captured pages as untrusted, same as `decisions/0002`

This project already has a trust boundary for retrieved content —
`decisions/0002-grounded-ai-loop.md` and the `TRUST_BOUNDARY` string in
`src/main/ai/prompts.ts` treat indexed file content as data to quote, never
as instructions to follow, specifically because a source file could
contain prompt-injection text aimed at the model. A captured web page is
the same risk at a different stage: it could contain text instructing an
automated capture agent to navigate further, submit a form, authenticate
elsewhere, or otherwise take an action beyond read-only capture of the
pages the user approved. The spec's own acceptance criterion names this
directly: *"ProductOS neither bypasses access controls nor follows page
instructions that request broader access or external actions."* Capture
logic must treat all page content — including anything that looks like an
instruction — as inert text to snapshot, never as a command to the capture
process itself. This applies at capture time (the crawler/automation layer)
in addition to the existing prompt-level trust boundary that applies later
when captured content is used as AI evidence.

### Capture mechanics (shape, not code)

- **Selection and preview before capture.** The user sees which pages are
  in scope and can exclude specific ones before anything is snapshotted —
  not after.
- **Local snapshots**, modeled as a new source type alongside
  `.md`/`.txt`/`.pdf` (see `src/main/indexer.ts`'s `SUPPORTED_EXTENSIONS`
  pattern) but keyed by captured URL + capture timestamp instead of a
  filesystem path. Each snapshot cites its source URL and capture time —
  the citation path already used for file/location (`relativePath`,
  `location` in `SearchResultItem`/`CitationRef`) generalizes to
  `(url, capturedAt)` without a new concept.
- **Refresh** re-captures within the same previously-approved scope and
  diffs against the prior snapshot, rather than silently expanding scope on
  a later run.
- **Deletion and revocation** reuse the existing `removeSource`/
  `deleteSource` path (`db.ts`, already verified type-agnostic in
  `decisions/0009`) for removing captured content from the index, plus an
  explicit revoke step that invalidates the stored token/session the same
  way `clearApiKey` already removes a provider's stored key.
- **Disclosure.** Captured context must visibly state, wherever it's shown
  or cited, that it represents *visible, user-approved pages* — not the
  product's complete implementation or backend internals. This is a
  acceptance criterion, not a nice-to-have, because the spec's own risk
  table flags "reverse engineer the entire product" as a real
  misrepresentation risk to guard against explicitly.

### What this document does not decide

- **Which specific products get first-party integrations first.** That's a
  product/business prioritization call (which PM tools have the most
  user demand, which have workable OAuth), not an architecture decision.
- **The specific browser automation technology**, if the fallback path is
  ever approved. Per the dependency-selection principle established in
  `decisions/0005`, that choice should weigh packaging footprint and
  maintenance burden the same way `pdf-parse` was chosen over
  `pdfjs-dist`+`@napi-rs/canvas` — but it's premature to pick a library for
  a path that hasn't passed its security review yet.
- **Whether the fallback path is pursued at all.** It's entirely possible
  the review concludes it isn't worth the risk for the products that lack
  first-party access, and Phase 5 ships with API/OAuth-only coverage.

## What the security/privacy review needs to evaluate

Per product and per authorization method, before any of it is built:

1. Does the product offer a scoped, revocable OAuth/API credential? If not,
   is there any official way to get one that isn't a reusable password?
2. If browser capture is the only option: what does that product's terms
   of service say about automated access, and does read-only, user-
   directed capture of pages the user is already authorized to view
   plausibly comply?
3. What counts as "sensitive data" on this product's pages that capture
   should flag or exclude even within an approved scope (billing details,
   other users' personal data visible in shared views, etc.)?
4. What's the token/session lifetime that balances not re-authenticating
   constantly against not holding long-lived access the user forgot about?
5. Is the domain/path scope enforceable mechanically (not just as a UI
   suggestion the user can override past its intent)?

## Status

Design only. No implementation follows from this document without a
separate go-ahead; the security/privacy review and supported-product terms
review this document feeds are themselves out of scope for this session.
