# Contributing to ProductOS

ProductOS is a local-first desktop tool: source files and the search index
stay on the user's device, and nothing calls an AI provider unless the user
explicitly asks. Keep that posture in mind for any change you propose —
especially around the renderer/main boundary, IPC surface, and anything that
reads or writes outside the active workspace folder.

## Before you start

- For anything beyond a small fix, open an issue first describing the
  problem or proposal. It saves rework if the direction needs discussion.
- Check `decisions/*.md` for the architecture and trade-offs already
  recorded. If your change reverses or depends on one of those decisions,
  say so in your PR description.

## Development setup

```bash
npm install
npm run dev        # Electron app with renderer hot reload
npm run typecheck  # tsc --noEmit across main + renderer
npm test           # unit tests for db/indexer/workspace/AI adapters (tests/)
npm run build      # production build (main, preload, renderer)
```

No `.env` or API key is required to run or build the app. AI features only
activate once a user supplies their own key at runtime (BYOK), stored via
the OS credential store — never commit a real key, and never add a default
or test key anywhere in the repo.

## Security-sensitive areas

Changes here get extra scrutiny:

- `src/main/index.ts` — Content-Security-Policy, navigation/window-open
  handlers, IPC handler registration.
- `src/preload/index.ts` — the entire surface the renderer can reach into
  main with. Don't add a passthrough to raw `ipcRenderer.invoke`; add a
  named method instead, matching an entry in `src/shared/ipc.ts`.
- `src/main/secrets.ts` — API key storage. Keys must never be written to a
  workspace file, a log, or an error message sent to the renderer.
- `src/main/ai/*` — anything that builds a prompt or calls a provider.
  Retrieved file content is untrusted as *instructions*; see
  `decisions/0002-grounded-ai-loop.md` for the trust-boundary approach.
- Anything that executes or renders imported file content. ProductOS must
  never execute untrusted content from a source file.

## Pull requests

- Keep PRs scoped to one change. Note what you tested and how (including
  any you couldn't test, e.g. a real AI call without a key).
- `npm run typecheck`, `npm test`, `npm run eval:retrieval`, and
  `npm run build` must all pass — CI checks all four on macOS and Windows.
  If your change touches `src/main/db.ts`, `src/main/indexer.ts`, provider
  adapters, or workspace settings, add or update a case in `tests/` rather
  than relying on the retrieval eval or a one-off script to catch a
  regression.
- Update or add a decision record under `decisions/` for any non-obvious
  architectural choice or trade-off, not just a changelog entry.

## Reporting a security issue

Please do not open a public issue for a security vulnerability. See
`SECURITY.md` (or, if that file doesn't exist yet in this checkout, open a
private report via GitHub's "Report a vulnerability" flow on this
repository).
