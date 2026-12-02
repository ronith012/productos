# Privacy

ProductOS is local-first. This document describes exactly what the app does
with your data, matched to what the code actually does — not aspirational
language. If you find a discrepancy between this file and the app's actual
behavior, please treat it as a bug and report it (see [SECURITY.md](SECURITY.md)
if the discrepancy is itself a security/privacy issue).

## What never leaves your device

- **Your source files.** When you add a source, ProductOS reads it from
  wherever it already lives on disk and references it in place — it is not
  copied into the workspace or anywhere else.
- **The search index.** Extracted text is chunked and stored in a local
  SQLite database (`<workspace>/.product-ide/index.sqlite`) used for
  offline keyword search. This file never leaves your machine and is
  rebuildable — deleting it loses no source data, only the index.
- **Workspace metadata** (`product-ide.json`, `sources.json`) — just paths
  and status, stored in the workspace folder you chose.
- **Saved artifacts** (`<workspace>/artifacts/*.md`) — Markdown files you
  explicitly saved from the Assistant panel.
- **Your AI provider API key(s)**, if you add any. Each provider's key is
  stored separately — adding a key for one provider never exposes it to, or
  overwrites, another's — and encrypted using your operating system's own
  credential store (Keychain on macOS, Credential Manager on Windows,
  libsecret on Linux) via Electron's `safeStorage` API. It is never written
  into a workspace file, a log, or an error message shown in the UI. Which
  provider is currently selected is stored app-wide (not per-workspace) in
  plain JSON, since a provider name isn't a secret.
- **Local search queries.** Typing in the Search panel, or in the context
  picker used by Chat/Artifacts, never makes a network request — it's a
  SQL query against your local index.

## What can leave your device, and when

Nothing is sent to an AI provider until you take one of these two explicit
actions:

- Clicking **Ask** in the Chat tab.
- Clicking **Generate** in the Artifacts tab.

When you do, exactly the following is sent to whichever provider you've
selected (Anthropic or OpenAI — picked in the Assistant panel's provider
settings) over HTTPS, from the app's main process:

- The excerpts you explicitly selected via the context picker checkboxes —
  nothing you didn't tick, and nothing selected automatically on your
  behalf.
- Your question (Chat) or topic (Artifacts).
- A system prompt instructing the model to answer only from the provided
  excerpts and to cite them.

The app's UI always shows you which provider and model will handle the
request, and the "insufficient context" state makes it visible when zero
excerpts were included.

**Nothing else is sent.** ProductOS does not send your full workspace, your
unselected source files, your file system layout, or any content outside
what you explicitly selected for that one request.

## What ProductOS does not do

- No telemetry or analytics of any kind.
- No cloud sync, account system, or server component. There is no
  "ProductOS backend" — the only network traffic the app ever makes is the
  direct Chat/Artifact call described above, straight to the provider you
  configured.
- No background network activity, update checks, or crash reporting.
- Retrieved file content from your sources is treated as untrusted *as
  instructions* (not as data) when building a prompt, as a prompt-injection
  mitigation — see
  [decisions/0002-grounded-ai-loop.md](decisions/0002-grounded-ai-loop.md).
  This reduces, but does not eliminate, the risk that a source file could
  attempt to manipulate a model's response.

## Exporting or restoring a workspace

"Export workspace…" writes a portable `.zip` containing workspace metadata
(`product-ide.json`), the source list (`sources.json`, paths and status
only), and saved artifacts (`artifacts/*.md`). It never includes your
source files themselves (they stay wherever they already live on disk) and
never includes the local search index (`.product-ide/`), since that's
disposable and gets rebuilt automatically the next time the workspace is
opened — including right after a restore. This file never leaves your
device unless you explicitly move or share it yourself; ProductOS does not
upload it anywhere.

"Restore from a backup…" extracts that zip into a new, empty folder you
choose and re-indexes it. If a source file's original path no longer
exists on the machine you restore to, that source is skipped during
re-indexing — the same reconciliation behavior as a normal rescan.

## Removing your data

- Remove a source from the Sources panel to delete its indexed content from
  the local search index immediately; it will no longer appear in search
  results or be selectable as AI context.
- Delete the `.product-ide/` folder inside a workspace to wipe and rebuild
  its search index from scratch, with no loss of your original source
  files.
- Clear your stored API key from the Assistant panel's provider settings at
  any time.
- Delete the workspace folder itself to remove everything ProductOS stored
  about it, including saved artifacts.

## Scope of this notice

This covers ProductOS's own code, as reviewable in this repository. It does
not cover the privacy practices of whichever AI provider you choose to use
— review their own policy before sending them any content.
