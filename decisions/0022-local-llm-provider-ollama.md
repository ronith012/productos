# 0022 — Local/offline LLM provider via Ollama: design, not implementation

## Scope of this document

This is a design decision, not an implementation. It exists so the next
session can build this against a settled shape instead of guessing at the
same questions `decisions/0007` and `decisions/0013` already answered once
for Anthropic/OpenAI. Nothing here is implemented yet — `src/main/ai/`
still only has `anthropic.ts` and `openai.ts`.

## Context

Both existing providers are cloud APIs: the user's question and ticked
evidence excerpts leave the device over the network, even though the key
itself is BYO and stored locally (`decisions/0007`, `src/main/secrets.ts`).
That's an explicit, disclosed trade-off (`PRIVACY.md`), not an oversight —
but it means the one AI feature in an otherwise local-first tool is also
the one place data leaves the machine.

A third provider backed by [Ollama](https://ollama.com) — a local HTTP
server that runs an LLM entirely on the user's own machine — would close
that gap for anyone willing to install it. This is explicitly **not** the
same shape as `decisions/0008`'s rejection of local embeddings. 0008 said
no because bundling a model and running inference in-process means a new
native/WASM dependency inside ProductOS's own packaging surface — real,
ongoing cost for a feature that didn't need to exist yet. Ollama is the
opposite shape: it's an already-running external service the user installs
and manages themselves, reached over plain HTTP to `localhost`. ProductOS
bundles nothing and ships no model; it's a fourth `ProviderAdapter`, exactly
as cheap to add as OpenAI was in `decisions/0007`.

## Decision

### Adapter: `src/main/ai/ollama.ts`

Implements the existing `ProviderAdapter` interface (`src/main/ai/types.ts`)
against Ollama's `/api/chat` endpoint (`POST http://localhost:11434/api/chat`,
`stream: false`, body `{ model, messages, options: { num_predict: maxTokens } }`).
Response shape is `{ message: { role, content }, done, ... }` — single
JSON object, not SSE, when `stream: false`, so no streaming-parser work is
needed despite Ollama supporting streaming. Maps `CompletionRequest.system`
into the first message with `role: 'system'`, the same shape OpenAI already
needed (`decisions/0007`), confirming the interface keeps holding under a
third, independently-designed wire format.

**No API key.** Ollama has no auth concept — anyone who can reach the port
can call it. This is the one place the existing contract doesn't quite
fit, so it needs one real interface change rather than a workaround:

- `ProviderAdapter` gets a new optional field: `requiresApiKey?: boolean`.
  Absent/`true` for `anthropicAdapter`/`openaiAdapter` (no change to either
  file); `false` for `ollamaAdapter`.
- `workspace.ts`'s `ask()`/`generateArtifact()` guard
  (`if (!apiKey) throw new Error('No API key configured...')`) becomes
  `if (provider.requiresApiKey !== false && !apiKey) throw ...` — Ollama
  calls `provider.complete()` with `apiKey: ''`, which the adapter simply
  ignores.
- `getProviderStatus()`'s `configured` field becomes
  `provider.requiresApiKey === false ? true : await hasApiKey(provider.id)`.
  A keyless provider is "configured" the moment it's selected — whether it
  actually *works* (server running, model pulled) is a different question,
  deliberately not folded into this field (see below).

### No fixed `defaultModel`

Anthropic and OpenAI's `defaultModel` names a specific model both companies
keep running. Ollama has no equivalent — "the model" is whatever the user
happened to `ollama pull`, and ProductOS has no way to know that in
advance. Setting `defaultModel: ''` and leaning on `decisions/0013`'s
existing free-text model field is the right near-term answer: it already
exists, already persists per-provider, and already shows a placeholder for
"the provider's default" — for Ollama that placeholder becomes something
like `e.g. llama3.1` (illustrative, not a value ProductOS assumes is
installed), and `getSelectedModelId()` resolving to an empty string must
become a user-facing error (`"No model selected for Ollama — install one
with 'ollama pull <name>' and enter its name in Settings."`) thrown from
`ask()`/`generateArtifact()` before any request is attempted, rather than
sending an empty `model` field to Ollama's API and surfacing its own 404.

**Not doing in v1, flagged as a follow-up:** a real dropdown populated from
Ollama's `/api/tags` (lists locally-installed models) instead of free
text. That's a strictly better UX — no risk of typo'd model names — but
it's new surface (an adapter-specific "list what's available" capability
the other two providers have no equivalent of) and the free-text field
already does the job correctly if more plainly.

### Connectivity is a health check, not a config flag

Whether the Ollama *server* is actually reachable (`localhost:11434`
refusing the connection vs. accepting it) is a runtime fact, not something
that belongs in `configured`. `configured` must stay cheap — it's read on
every settings-panel render and provider switch, same as today — and must
not make a network call just to answer "is a key present." Instead:

- A new, separate, on-demand check — call it `checkOllamaConnection()` —
  does a short-timeout `GET /api/tags` only when the user has Ollama
  selected and opens/focuses the provider settings panel, not on every
  `getProviderStatus()` call. Surfaced in `ProviderSettings.tsx` as its own
  status line ("Ollama: connected, 3 models available" / "Ollama: not
  reachable — is it running?"), separate from the existing
  configured/not-configured key indicator, because they answer genuinely
  different questions (key present vs. server reachable) and conflating
  them into one boolean would make `ProviderStatus.configured` lie for
  every other provider that's never needed a liveness check.
- `ollamaAdapter.complete()` itself must distinguish, in the error it
  throws, a connection failure (`ECONNREFUSED` — "Ollama isn't running")
  from a 404 naming an unpulled model, from any other HTTP error — the
  same "redact/clarify the real cause" spirit `anthropic.ts`/`openai.ts`
  already apply to their own error paths (`decisions/0007`), just for a
  different failure mode (no key to redact, but a much more common
  "it's not running yet" first-run failure to make legible).

### Host is hardcoded to localhost, not configurable, in v1

`http://localhost:11434` (Ollama's fixed default port) is not exposed as a
setting. A configurable host would let Ollama point at a *remote* machine
— at which point this is no longer "nothing leaves your device," and
reopens exactly the disclosure question `PRIVACY.md` exists to answer
plainly. If remote-Ollama support is ever wanted, it should be its own,
separately-reviewed decision, not a side effect of this one.

### PRIVACY.md and README

Implementation must add a line to `PRIVACY.md` stating plainly that the
Ollama provider only ever talks to `localhost` and that choosing it means
no part of a question or its evidence leaves the device — the whole point
of adding it — plus a `README.md` mention that Ollama is an optional third
provider requiring a separate local install (ProductOS doesn't install or
manage the Ollama server itself).

## What this does not change

No change to `CompletionRequest`, `CompletionResult`, the registry shape
in `ai/index.ts`, or `decisions/0013`'s per-provider model-override storage
— all three already generalize correctly to a third provider, same
conclusion `decisions/0007` reached verifying the second one.

## Open follow-up

- Implement `src/main/ai/ollama.ts`, the `requiresApiKey` field, the
  guard/status changes in `workspace.ts`, `checkOllamaConnection()` and
  its IPC channel, and the `ProviderSettings.tsx` status line — this
  document authorizes none of that by itself, same boundary `decisions/
  0010` drew.
- `/api/tags`-backed model dropdown (see above) — nice-to-have, not
  required for a correct v1.
- No decision made on whether Ollama should become the **default**
  selected provider for a privacy-maximizing build variant — out of scope
  here; this only adds it as a third option.
