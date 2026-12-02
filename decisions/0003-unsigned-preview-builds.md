# 0003 — Unsigned preview installers

## Context

Phase 3 calls for macOS and Windows preview installers. Proper code
signing needs an Apple Developer ID certificate and a Windows
code-signing certificate — both paid, identity-bound credentials that
can't be provisioned by an AI assistant and require the project owner's
own Apple/Microsoft-verified identity. The spec's own risk table
anticipates this: "Installer signing is costly or unavailable → publish
unsigned preview limitations honestly and revisit signing before broad
release."

## Decision

Ship via `electron-builder`, configured in `electron-builder.yml`,
**explicitly unsigned**:

- macOS: `identity: null`, `hardenedRuntime: false`, `gatekeeperAssess:
  false` — produces a DMG (x64 + arm64) that triggers Gatekeeper's
  "unidentified developer" warning. Users bypass it via
  right-click → Open, or System Settings → Privacy & Security.
- Windows: `signAndEditExecutable: false` — produces an NSIS installer
  that triggers SmartScreen's "unrecognized app" warning.

This is a conscious, documented trade-off, not an oversight — signing
should be revisited before a broad (non-preview) release, per the spec.

**`better-sqlite3`'s native binary is unpacked from the asar archive**
(`asarUnpack: ["**/better-sqlite3/**/*"]`), since Node can't `dlopen` a
native addon from inside one. Verified by building locally and
confirming `better_sqlite3.node` lands under `app.asar.unpacked/`, and by
launching the packaged `.app` directly (not just `npm run dev`) to
confirm the SQLite-backed workspace flow still works outside the dev
environment.

**CI packages on every push**, not just on tag/release, as a smoke test
that packaging itself doesn't silently break — `dist:mac` runs on the
`macos-latest` matrix job, `dist:win` on `windows-latest` (native,
no `wine` needed since the Windows job runs on an actual Windows
runner). No publish step exists yet; nothing is uploaded or released
automatically. `npm run dist:win` run manually from a Mac would need
`wine` for NSIS — this is only expected to run on an actual Windows
machine or CI.

## Open follow-up

- No release workflow (tag → build → attach installers to a GitHub
  Release with checksums) exists yet; CI only verifies packaging
  succeeds.
- Revisit `identity`/`signAndEditExecutable` once Developer ID / Windows
  signing certificates exist.

## App icon

A custom icon lives at `build/icon.png` (1024×1024 source), with
`build/icon.icns` (macOS) and `build/icon.ico` (Windows) generated from
it and referenced explicitly via `mac.icon` / `win.icon` in
`electron-builder.yml`. Verified by building the macOS DMG locally and
confirming `CFBundleIconFile` in the packaged `.app`'s `Info.plist`
points at the custom `icon.icns`, and that it renders correctly.
