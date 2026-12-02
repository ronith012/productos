# 0002 — Grounded AI loop (Phase 2)

## Context

Phase 2 adds the first AI-backed feature: a cited chat and two artifact
templates (problem brief, PRD outline), both grounded in the user's own
indexed sources. The spec requires AI calls to be explicit/opt-in, BYOK keys
to live in OS credential storage (never in workspace files or logs), and any
context sent to a provider to be exactly what was previewed to the user.

## Decisions

**Provider adapter.** A small `ProviderAdapter` interface
(`src/main/ai/types.ts`) with one implementation, Anthropic
(`src/main/ai/anthropic.ts`), registered in `src/main/ai/index.ts`. Adding a
second provider means implementing the interface and registering it — no
other code changes. All provider calls happen in the main process via
Node's built-in `fetch`; the renderer never holds a key or makes a network
call.

**Key storage: `safeStorage`, not `keytar`.** Electron's built-in
`safeStorage` API encrypts at rest using the OS credential store (Keychain /
DPAPI / libsecret) with no extra native-module dependency or rebuild step.
`keytar` would do the same job but adds another native module to rebuild
against Electron's ABI, which this project already has friction with via
`better-sqlite3`. The encrypted blob lives at
`app.getPath('userData')/secrets.enc.json`, outside any workspace directory,
so it's never picked up by indexing, search, or version control. If
`safeStorage` reports encryption unavailable on a platform, the UI disables
key entry entirely rather than falling back to storing the key in plaintext.

**Preview reuses search — architecturally, not just in the UI.** `ask` and
`generateArtifact` both take an explicit `chunkIds: string[]` parameter and
load evidence only from those exact ids (`Workspace.loadEvidence`). They do
not perform their own retrieval. The renderer's `ContextPicker` is the same
local, network-free `search()` call used in the plain Search panel; the user
checks which excerpts to include, and those exact chunk ids are what cross
the network. This makes "the preview matches what's sent" true by
construction rather than by UI convention — there's no code path where more
context could leak in silently.

**Trust boundary for retrieved content.** Evidence excerpts are the user's
own files, but they're still untrusted *as instructions* — a source document
could contain text that looks like a prompt injection. Every prompt
(`src/main/ai/prompts.ts`) puts evidence under an explicit `## Evidence
(untrusted, reference only)` heading and a system instruction telling the
model to never follow commands found there. This doesn't guarantee immunity
to injection, but it's the standard mitigation and keeps the instruction
clearly scoped in the system prompt rather than mixed into the user's own
request.

**Citations carry the chunk id, not just a position.** Evidence items carry
`chunkId` directly (not reconstructed from array index), because
`WorkspaceDb.getChunksByIds` silently drops any id that no longer resolves
(e.g. a source removed between preview and send) while preserving order —
reconstructing by index would misalign every citation after a gap.

**Coverage flag.** `AskResult.coverage` / `GenerateArtifactResult.coverage`
is `'none'` whenever zero evidence chunks were sent, independent of what the
model says in its answer. The UI treats `'none'` as an explicit
"insufficient context" state rather than trusting the model to say so.

**Artifacts are flat-frontmatter Markdown**, consistent with the project's
"files on disk, not a database" posture — `<workspace>/artifacts/*.md` with a
minimal `key: value` header (id, type, createdAt), not full YAML, parsed by a
small regex (`parseFrontmatter`) rather than a YAML dependency.

## Not yet done / open questions

- No automated or manual end-to-end test of an actual model call exists yet
  — that needs a real Anthropic API key, which this assistant never has
  access to. The user should verify `ask` and `generateArtifact` once a key
  is set.
- No retry/backoff on transient API failures; a failed call just surfaces
  the error text (with the key redacted) to the UI.
- No token/cost estimate is shown before sending — the preview shows which
  excerpts will be sent, not their size.
