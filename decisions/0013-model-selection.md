# 0013 — Per-provider model selection

## Context

`decisions/0007` deferred this explicitly: "Exposing model choice is a UI
question, not an interface one; the adapter contract already accepts any
`model` string in `CompletionRequest`." `ask()`/`generateArtifact()` always
sent `provider.defaultModel` — `claude-sonnet-4-5` or `gpt-4o-mini` — with no
way to use a different model without editing source. Picked this up as a
bounded follow-up now that the provider interface and its test coverage
(`decisions/0012`) are both settled.

## Decision

Same shape as provider selection in `decisions/0007`, one level down:

- `AppSettings.selectedModels` is `Record<providerId, string>`, not a single
  global field — switching providers must never carry one provider's model
  string over to another, the same isolation principle `secrets.ts` already
  applies to API keys.
- `getSelectedModelId(providerId)` (private, `workspace.ts`) resolves to the
  stored override for that provider, trimmed, or `getProvider(providerId)
  .defaultModel` if there's no override or it's empty/whitespace-only.
- `setSelectedModel(model: string): Promise<ProviderStatus>` (exported):
  resolves the *currently selected* provider, stores the trimmed model
  against that provider's id, or **deletes** the entry if the trimmed value
  is empty — so clearing the field reverts to the default rather than
  persisting `""` and sending that to the provider's API as a model name.
- `getProviderStatus().model` now returns the resolved model (override or
  default), not always `provider.defaultModel` — `ask()`/`generateArtifact()`
  both now call `getSelectedModelId(provider.id)` instead of reading
  `provider.defaultModel` directly.
- New IPC channel `ai:setSelectedModel`, wired through `ipc.ts` →
  `main/index.ts` → `preload/index.ts`, matching `setSelectedProvider`'s
  existing pattern exactly.
- **No curated model list.** The adapter already accepts any model string
  (0007's point); ProductOS doesn't track which models exist for either
  provider, so a dropdown of "known good" models would mean maintaining a
  list that goes stale every time either provider ships a new model. A free-
  text field, defaulting to (and clearly showing) the provider's own
  default, is more honest about what ProductOS actually knows.

### UI

`ProviderSettings.tsx` gets a "Model" text field next to the provider
dropdown: pre-filled with the currently resolved model, a placeholder
showing the provider's default, a submit button disabled when nothing
changed, and a "Reset to default (…)" link shown only when a custom
override is actually active. Switching providers updates the field to that
provider's own resolved model (via a `useEffect` keyed on
`status.providerId`/`status.model`, not on every keystroke).

## Verification

- `npm run typecheck`, `npm run build`, and `npm run eval:retrieval` all
  pass unchanged.
- Extended `tests/workspace.test.ts` (3 new cases): status defaults to each
  provider's own `defaultModel`; a custom model persists per-provider and
  survives switching away and back without leaking to the other provider;
  an empty/whitespace model clears the override back to the default.
- Extended `tests/workspace-lifecycle.test.ts` with an end-to-end case:
  mocks `globalThis.fetch`, sets a custom model, calls the real
  `Workspace.ask()`, and confirms the outbound request body's `model` field
  — and the returned `AskResult.model` — match the custom value, not
  `provider.defaultModel`. This is the one case that would have passed with
  the settings plumbing correct but the actual `ask()`/`generateArtifact()`
  call sites still silently ignoring it.
- Not tested against a live provider API (no committed test ever calls a
  real external API — same boundary `decisions/0007` drew).
