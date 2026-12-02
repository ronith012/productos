# ProductOS

Desktop IDE for product managers, built around a local **Product Context
Engine**: import product materials, index them on-device, and search/retrieve
grounded evidence for your work. See
[`decisions/0001-architecture-and-mvp-slice.md`](decisions/0001-architecture-and-mvp-slice.md)
for what this milestone does and doesn't cover.

## Status

Milestone 0 — local-only vertical slice. No AI provider is wired up yet, and
nothing in this app makes a network call. Supported source types: Markdown
and plain text (PDF is tracked but reported as unsupported for now).

## Running it

```bash
npm install
npm run dev
```

This opens the Electron app with hot reload on the renderer. On first launch,
pick or create a workspace folder, then add some `.md`/`.txt` files to index
and search them.

```bash
npm run build      # production build
npm run typecheck   # TypeScript project-wide check
```

## Layout

```
src/
  main/        Electron main process: workspace lifecycle, SQLite+FTS5, IPC handlers
  preload/     contextBridge — the only surface the renderer can reach into main with
  renderer/    React UI (workspace picker, source list, search panel)
  shared/      IPC channel names and payload types shared by main/preload/renderer
decisions/     architecture decision notes
```

A workspace folder (anywhere on disk, user-chosen) gets:

```
your-workspace/
  product-ide.json   # workspace metadata
  sources.json        # source path manifest
  .product-ide/        # rebuildable cache — safe to delete (index.sqlite lives here)
```
