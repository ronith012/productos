# ProductOS

[![CI](https://github.com/yellowbadge/productos/actions/workflows/ci.yml/badge.svg)](https://github.com/yellowbadge/productos/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A desktop tool for product managers, built around a local **Product Context
Engine**: import your product materials, index them on your own machine, and
search or ask grounded questions against them. Nothing leaves your device
unless you explicitly ask a question or generate an artifact — see
[PRIVACY.md](PRIVACY.md) for exactly what that means.

## Status

Phase 1 (local search) and Phase 2 (grounded AI loop) are implemented. This
is a pre-release developer build. Download the latest packaged build —
macOS: [`ProductOS-0.1.2.dmg`](https://github.com/yellowbadge/productos/releases/download/v0.1.2/ProductOS-0.1.2.dmg)
(Intel) / [`ProductOS-0.1.2-arm64.dmg`](https://github.com/yellowbadge/productos/releases/download/v0.1.2/ProductOS-0.1.2-arm64.dmg)
(Apple Silicon), Windows: [`ProductOS.Setup.0.1.2.exe`](https://github.com/yellowbadge/productos/releases/download/v0.1.2/ProductOS.Setup.0.1.2.exe)
— or run it from source below. See [`decisions/`](decisions) for the
architecture and trade-offs behind each milestone, or the development
journey write-up for a narrative walkthrough: [overview & AI
orchestration](https://app.notion.com/p/42fc2bfb323e81c58c77f8f8bf6ab51e) /
[visual architecture &
diagrams](https://app.notion.com/p/42fc2bfb323e81ffacc2e33d45778148).

## Getting started

**Requirements:** [Node.js](https://nodejs.org) 22+, and `npm`.

```bash
git clone https://github.com/yellowbadge/productos.git
cd productos
npm install
npm run dev
```

This opens the ProductOS window with hot reload on the UI. From there:

1. **Open or create a workspace.** Pick any folder on disk — ProductOS
   stores a small amount of metadata inside it (see below) but never
   touches anything else on your machine.
2. **Add sources.** Click "Add sources" and pick `.md`, `.txt`, or `.pdf`
   files. They're indexed locally into a SQLite full-text index — no network
   call happens here.
3. **Search.** Use the Search panel to run a local, offline keyword search
   over everything you've indexed. Results cite the file and section they
   came from.
4. **(Optional) Ask grounded questions.** Open the Assistant panel. Pick a
   provider (Anthropic or OpenAI) and add its API key — optional, and can be
   done any time; search and source management work without one. Each
   provider keeps its own key, so switching providers never loses the other
   one's. If you add a key:
   - Search for relevant excerpts the same way you did above, and tick the
     ones you want to include as context.
   - Ask a question, or generate a **problem brief** / **PRD outline**
     artifact. Only the excerpts you ticked are sent to the provider, and
     the answer comes back with numbered citations back to those excerpts.
   - Saved artifacts land as Markdown files in your workspace's
     `artifacts/` folder — they're yours, not locked into the app.
5. **(Optional) Back up or move a workspace.** Click "Export workspace…" to
   save a portable `.zip` (workspace metadata, the source list, and saved
   artifacts — not the source files themselves, which stay wherever they
   already live on disk, and not the local search index, which is
   disposable and gets rebuilt automatically). From the start screen,
   "Restore from a backup…" extracts that zip into a new, empty folder and
   re-indexes it from the restored source list.

## Other commands

```bash
npm run build       # production build (main, preload, renderer)
npm run typecheck   # TypeScript check across the whole project
npm test            # unit tests (tests/) for the core indexing/storage/AI logic
npm run eval:retrieval  # retrieval quality against a fixed evaluation set
npm run bench:perf      # indexing/search performance on a synthetic corpus
```

## What's on disk

A workspace is just a folder you chose, plus:

```
your-workspace/
  product-ide.json     # workspace metadata
  sources.json          # list of source files you've added (referenced in place, not copied)
  .product-ide/          # rebuildable local search index — safe to delete
    index.sqlite
  artifacts/              # Markdown files you've saved from the Assistant panel
```

Your AI provider API key is **not** stored in the workspace — it's kept in
your OS's own credential store (Keychain on macOS, Credential Manager on
Windows). See [PRIVACY.md](PRIVACY.md) for details.

## Layout

```
src/
  main/        Electron main process: workspace lifecycle, SQLite+FTS5, AI provider calls, IPC handlers
  preload/     contextBridge — the only surface the renderer can reach into main with
  renderer/    React UI (workspace picker, source list, search, assistant panel)
  shared/      IPC channel names and payload types shared by main/preload/renderer
decisions/     architecture decision notes — read these before changing security-sensitive code
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Found a security issue? See
[SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE)
