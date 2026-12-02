# 0001 — Architecture and Milestone-0 scope

**Status:** Accepted for Milestone 0 (Phase 1 vertical slice). Revisit at Phase 2.

## Decision

- Electron + TypeScript + React, built with `electron-vite`. Matches the spec's
  recommended stack and lower-friction contributor path.
- `better-sqlite3` for local storage, with an FTS5 virtual table for lexical
  search. Native module; `electron-builder install-app-deps` rebuilds it for
  Electron's ABI on `postinstall`.
- Workspace layout on disk follows the spec exactly: `product-ide.json`,
  `sources.json`, `.product-ide/` (rebuildable cache — holds `index.sqlite`).
- IPC is a single narrow, typed surface (`src/shared/ipc.ts`) exposed through
  `contextBridge` in `src/preload/index.ts`. The renderer never gets a raw
  `ipcRenderer` handle, `nodeIntegration` is off, `contextIsolation` and
  `sandbox` are on, and navigation/new-window requests from web content are
  denied outright.
- Content-Security-Policy is `default-src 'self'` with no remote origins,
  enforced both via a `<meta>` tag and `session.defaultSession` headers.

## What's in Milestone 0

Workspace create/open, file+folder import (Markdown/TXT only), extraction and
chunking that respects markdown heading boundaries, FTS5 lexical search with
citations (relative path + heading/location), source status tracking, manual
rescan (detects changed/deleted files), and source removal (cascades to
chunks and FTS rows).

## What's deliberately deferred

- **PDF extraction.** Needs a parsing dependency decision (e.g. `pdf-parse`
  vs. `pdfjs-dist`) and a sandboxing discussion since PDFs can contain active
  content. Files with a `.pdf` extension are now tracked with status
  `unsupported` and a clear reason, per the spec's "report clearly, not
  silently skip" requirement — they are not silently dropped.
- **Semantic/vector retrieval.** Spec treats this as a stretch goal gated by a
  relevance evaluation; lexical FTS5 is the reliable baseline for now.
- **AI provider integration, BYOK, chat/artifacts.** Entire Phase 2. No
  network egress exists anywhere in this milestone.
- **Live file watching.** Rescan is manual (button-triggered) rather than a
  background watcher, to keep the first slice simple and avoid additional
  OS-level file-watch permissions before the core loop is validated.

## Open questions carried forward (see spec §11)

Product name/trademark clearance, first AI provider, whether to default to
local embeddings, final OS/signing matrix, and whether sources are
referenced in place vs. copied (currently: referenced in place, matching the
spec's default recommendation).

**OSS license: resolved.** MIT, chosen for simplicity and to keep friction
low for others to adopt or fork. See `LICENSE`.
