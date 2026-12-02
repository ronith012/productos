# 0007 — Provider interface stabilization

## Context

Phase 4's deliverables list "plugin/provider interface stabilization." Since
Phase 2, `src/main/ai/types.ts` has defined a `ProviderAdapter` interface and
`src/main/ai/index.ts` a registry keyed by provider id, with the stated intent
("the registry exists so adding a second adapter never touches the
chat/artifact call sites") that it would generalize beyond Anthropic. That
intent was never actually exercised — only one adapter existed, so the
interface's shape was a guess, not something proven against a second,
genuinely different API.

`src/main/secrets.ts` already stored keys per `providerId` rather than as a
single global key, which turned out to be exactly the right shape for this
work and needed no changes.

## Decision

### A second real adapter: OpenAI

Added `src/main/ai/openai.ts` implementing `ProviderAdapter` against OpenAI's
Chat Completions API. Chosen specifically because its shape differs from
Anthropic's Messages API in the two ways most likely to leak through a
poorly-abstracted interface:

- **Auth header**: `Authorization: Bearer <key>` vs. `x-api-key: <key>` +
  `anthropic-version`.
- **System prompt placement**: OpenAI has no top-level `system` field — it's
  just the first message, with `role: 'system'`. Anthropic's `system` is
  separate from `messages`. `CompletionRequest.system` stays optional and
  each adapter maps it into its own wire format; callers never see the
  difference.
- **Response shape**: `choices[0].message.content` vs. a `content` block
  array with typed blocks.

Both adapters redact the API key from any error message the same way (the
pattern `anthropic.ts` already established), confirming that wasn't
accidentally Anthropic-specific either.

No change was needed to `CompletionRequest`, `CompletionResult`, or
`ProviderAdapter` themselves — the interface as designed in Phase 2 held.
That's the actual "stabilization": not a rewrite, but evidence the contract
was already correct, obtained by proving it against a second implementation
rather than asserting it.

### Provider selection

Previously every call site (`ask`, `generateArtifact`, `getProviderStatus`,
`setProviderApiKey`, `clearProviderApiKey`) hardcoded `DEFAULT_PROVIDER_ID`.
With two real providers, that's no longer a placeholder — it's a missing
feature. Added:

- `getSelectedProviderId()` / `setSelectedProvider()` in `workspace.ts`,
  backed by a new app-wide `app-settings.json` in Electron's `userData`
  (same directory and pattern as `recent-workspaces.json`). Plain JSON, not
  encrypted — a provider id isn't a secret, and this setting isn't
  workspace-scoped (it's a property of the installation, like the API keys
  themselves), so it doesn't belong in `product-ide.json`.
- `isKnownProvider()` in `ai/index.ts`, so an unrecognized id (a stale
  setting from a provider that no longer exists, or a bad IPC payload) falls
  back to `DEFAULT_PROVIDER_ID` on read and is rejected outright on write.
- Every call site that used to hardcode `DEFAULT_PROVIDER_ID` now resolves
  the selected provider at call time — none of them otherwise changed.

Because `secrets.ts` already keyed API keys by provider id, switching
providers in the UI correctly shows each provider's own configured/not-
configured state — there was no risk of one provider's key leaking into
another's slot.

### UI

`ProviderSettings.tsx` now fetches `listProviders()` on mount and renders a
`<select>` — but only when more than one provider is registered, so a future
single-provider build (or a stripped-down fork) doesn't show a pointless
dropdown with one option. Switching calls `setSelectedProvider()` and
refreshes the status line, which immediately reflects the newly-selected
provider's own key state.

## Verification

- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all pass
  unchanged.
- Wrote an ad hoc script (not committed) using the same `require.cache`
  electron-stub technique as decisions/0006, run through Electron via
  `ELECTRON_RUN_AS_NODE`, that: confirmed both adapters are registered;
  confirmed the default selected provider is Anthropic; set an Anthropic key
  and confirmed it reports configured; switched to OpenAI and confirmed it
  reports *unconfigured* (proving keys don't leak across providers); set an
  OpenAI key and confirmed it reports configured; **reloaded the module
  fresh** (simulating an app restart) and confirmed both the selection and
  the OpenAI key persisted to disk; and confirmed `setSelectedProvider`
  rejects an unknown provider id with a named error. All six checks passed.
- No live network call was made against either provider's API in this
  verification — that would need a real API key and would be a live external
  call from an automated script, which is out of scope here. The adapters'
  request/response shapes were verified by code inspection against each
  provider's current public API docs, the same level of verification
  `anthropic.ts` originally shipped with.

## Open follow-up

- No model picker — each provider uses its own hardcoded `defaultModel`
  (`claude-sonnet-4-5`, `gpt-4o-mini`). Exposing model choice is a UI
  question, not an interface one; the adapter contract already accepts any
  `model` string in `CompletionRequest`.
- No streaming. Both APIs support it; `ProviderAdapter.complete()` returns a
  single `CompletionResult`, matching the existing Chat/Artifact UI, which
  waits for a complete answer rather than rendering tokens incrementally.
  Adding streaming would be an interface change, not a stabilization of the
  current one, and isn't a spec requirement.
- No third-party/community adapter loading mechanism (e.g. a plugin folder).
  "Stabilization" here means the built-in registry's contract is proven
  sound; dynamic plugin loading is a different, larger feature the spec
  doesn't call for.
