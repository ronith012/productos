# 0021 — better-sqlite3 / Node / Electron N-API alignment

## Context

CI started failing on both macOS and Windows after `actions/setup-node`
and `actions/checkout` were bumped to v7 (fixing a Node 20 deprecation
warning on the actions' own internal runtime — see the commit history
around that change). That bump pulled in a change that moved the CI
runner's resolved Node version to 24, and `npm ci` started failing:

```
npm error prebuild-install warn install No prebuilt binaries found (target=24.22.3 runtime=node arch=x64 libc= platform=win32)
npm error gyp ERR! find VS could not find a version of Visual Studio 2017 or newer to use
```

`better-sqlite3@11.9.1` (the version in use) has no prebuilt binary for
Node 24, so npm fell back to compiling from source via `node-gyp`,
which has no native toolchain on either CI runner.

## Decision — short term: pin Node to 22 in CI

`better-sqlite3@11.9.1` does have a prebuilt binary matching Node 22's
ABI (`NODE_MODULE_VERSION` 127), so pinning `actions/setup-node`'s
`node-version` to `22` in both `ci.yml` and `release.yml` (and the
README's stated requirement) fixes the immediate CI failure without
touching any dependency.

## Decision — long term: upgrade better-sqlite3, which forced an Electron bump too

Pinning Node 22 forever isn't a real fix — it just avoids the gap.
`better-sqlite3@13.x` solves the underlying problem properly: instead
of downloading a prebuilt binary matched to the exact Node ABI version
at install time (`prebuild-install`), it bundles portable N-API
binaries directly in the npm package itself (`prebuilds/darwin-arm64.node`,
`win32-x64.node`, etc.), one per OS/arch, with **no per-Node-version
compile step**. That's what actually makes Node 24 (and future
versions) work without a toolchain.

The native addon in `13.x` is compiled with `NAPI_VERSION=10`. That
surfaced a second, separate problem on upgrade: the app's bundled
Electron (`33.2.1`) embeds Node `20.18.x`, whose N-API implementation
only goes up to **napi 9** — loading the `13.x` addon under Electron
segfaulted (`SIGSEGV`) immediately on `new Database(...)`, even though
the exact same addon worked fine under a plain, newer Node runtime.
This is an N-API *version* mismatch, not a Node *major version* one —
it only shows up when the module actually runs inside Electron's main
process, not in CI's plain-Node test run.

Checked Electron's `DEPS` file (`node_version`) across majors to find
the first one with N-API 10 support:

| Electron | embedded Node |
| -------- | -------------- |
| 33       | 20.18.0 (napi 9) |
| 34       | 20.18.1 (napi 9) |
| 35       | 22.14.0 (napi 10) |

Bumped `electron` `33.2.1` → `35.7.5` — the first version with N-API
10 support, chosen over jumping straight to the current latest major
(45 at the time) to keep the change as small as it can be while still
fixing the root cause.

**Verified locally** under the actual Electron 35.7.5 runtime (not
just plain Node):
- `process.versions.napi` reports `10`.
- `better-sqlite3`, including an `fts5` virtual table query, works
  with no crash.
- `npm run typecheck` is clean.
- `npm test` (which runs under Electron via `tests/run-tests.cjs`,
  not plain Node) passes all 42 tests, including the DB/FTS5/
  workspace-lifecycle tests that exercise this code path.
- `npm run build` succeeds.

`@types/better-sqlite3` bumped `7.6.12` → `9.6.0` alongside it (no
bundled `.d.ts` in the `13.x` package itself, so the separate types
package is still needed).

Node in CI stays pinned at `22` — that's unrelated to this fix.
Electron bundles its own Node/N-API regardless of what Node version
built it; what matters for the app's actual runtime is Electron's
embedded version, now 35's napi 10, not the CI runner's Node 22.

## Open follow-up

- Not yet verified on CI (only verified locally on macOS at the time
  of writing) — confirm `npm ci` + `npm test` + packaging succeed on
  both CI runners with `better-sqlite3@13.2.0` + `electron@35.7.5`
  before considering this closed.
- Electron 35 is not the current latest major (45 at the time of
  writing) — revisit a further bump later as its own, separately
  tested change; this decision only went as far as the minimum jump
  needed to fix the N-API mismatch.
