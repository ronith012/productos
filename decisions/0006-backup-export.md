# 0006 — Backup and export

## Context

Phase 4's deliverables list "backup/export," with an explicit acceptance
criterion: "Workspace migration and backup restore are exercised on
representative data." The spec also says to "keep data formats documented
and exportable; avoid a proprietary-only workspace format" and to "document
a portable export format for later team use."

While building this, re-reading `Workspace.open()` surfaced that
`PRIVACY.md`'s existing claim — "Delete the `.product-ide/` folder... to
wipe and rebuild its search index from scratch, with no loss of your
original source files" — was **not actually true**. Deleting the cache and
reopening the workspace created a fresh, empty database and nothing
re-indexed it from `sources.json`; the file was written on every
add/rescan but never read back. This was a real gap between documented and
actual behavior (the same category of problem `PRIVACY.md`'s own opening
paragraph asks readers to report as a bug), not something introduced by
this change — it just happened to be the same underlying mechanism this
Phase 4 item needed anyway.

## Decision

### Fixed: rebuild-the-index-from-manifest

`Workspace.open()` now checks `db.listSources().length === 0` after
opening the database; if empty and `sources.json` has entries, it calls
the new `rebuildIndexFromManifest()`, which re-indexes every path in the
manifest through the existing `addSources` path. This makes the
`PRIVACY.md` claim true, and it's also exactly the mechanism a restored
workspace needs, since an export deliberately excludes the index.

### Export format

`Workspace.exportToArchive(destinationZipPath)` writes a `.zip`
(via `adm-zip`, a pure-JS zero-dependency library — same reasoning as
`pdf-parse`'s choice in decisions/0005: avoid a second native-rebuild
dependency alongside `better-sqlite3`) containing:

- `product-ide.json` — workspace metadata.
- `sources.json` — the source manifest (paths and status, not content).
- `artifacts/` — saved Markdown artifacts.
- `export-manifest.json` — `{ schemaVersion, exportedAt, workspaceName }`,
  for future format evolution.

**Deliberately excluded:**
- **Source files themselves.** They live outside the workspace folder and
  are the user's own data elsewhere; silently copying them into a backup
  would be a size and privacy surprise, and conflicts with the "reference
  files in place" local-first design. The export is forward-portable (the
  files must still be reachable at their recorded paths after a restore,
  the same assumption a normal rescan already makes) rather than
  self-contained — this is a real limitation, not fixed here, and is
  documented in `PRIVACY.md` and `README.md`.
- **`.product-ide/`.** Disposable cache; rebuilt via
  `rebuildIndexFromManifest` on next open, including right after restore.

This is a plain zip of JSON and Markdown, not a proprietary format, per the
spec's requirement.

### Restore

`Workspace.importFromArchive(archivePath, destinationDir)` refuses to
extract into a directory that already has a `product-ide.json` (would
silently clobber an existing workspace) or that already has any files in
it (avoids cluttering a folder the user didn't intend for this), then
extracts and calls `Workspace.open()`, which triggers the index rebuild
automatically.

### UI

"Export workspace…" in the app header (only available with a workspace
open); "Restore from a backup…" on the start screen next to "Open or
create a workspace folder…". Both use native save/open dialogs, matching
the existing `pickWorkspaceDirectory`/`pickSourcePaths` pattern.

## Verification

- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all
  pass unchanged.
- Built the real `.dmg` locally and confirmed `adm-zip` (pure JS, no
  native binary) is bundled correctly in the packaged `app.asar`.
- Wrote an ad hoc script (not committed — a one-off verification, not a
  permanent test suite) that, using the real `Workspace` class against
  real files on disk: created a workspace, added a source, saved an
  artifact, confirmed search worked, exported to a zip, **deleted
  `.product-ide/` from the original workspace and confirmed reopening it
  auto-rebuilt the index and search still worked**, confirmed the zip
  itself never contains `.product-ide/`, imported the zip into a fresh
  directory and confirmed the restored workspace's index auto-rebuilt and
  search worked there too, and confirmed importing into a non-empty
  directory or an existing workspace directory both correctly refuse.
  All nine checks passed.

## Open follow-up

- No re-mapping of source paths on restore (e.g., restoring on a different
  machine where the original absolute paths don't exist). A missing source
  is simply skipped during re-indexing, same as an ordinary rescan — not a
  regression from this change, but a real limitation of the "reference
  files in place" design that a future team/sync feature (Phase 5, per the
  spec's renumbering after Phase 5/Product Surface Capture was dropped)
  would need to address properly.
- No encryption of the export zip. It contains no secrets (the API key is
  never written to any workspace file, per `PRIVACY.md`), but it does
  contain source paths, status, and artifact content — treat it with the
  same care as the workspace folder itself.
