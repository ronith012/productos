import { anthropicAdapter } from './anthropic'
import { openaiAdapter } from './openai'
import type { ProviderAdapter } from './types'

// The registry is the only thing that changes when a provider is added —
// `ask`/`generateArtifact` in workspace.ts call `getProvider(selectedId)`
// and never know which adapters exist. Two adapters with genuinely
// different auth schemes and request/response shapes (see anthropic.ts vs
// openai.ts) is what proves that contract actually holds, not just a
// single-implementation interface that happens to compile.
const PROVIDERS: Record<string, ProviderAdapter> = {
  [anthropicAdapter.id]: anthropicAdapter,
  [openaiAdapter.id]: openaiAdapter
}

export const DEFAULT_PROVIDER_ID = anthropicAdapter.id

export function getProvider(id: string): ProviderAdapter {
  const provider = PROVIDERS[id]
  if (!provider) throw new Error(`Unknown AI provider: ${id}`)
  return provider
}

export function listProviders(): ProviderAdapter[] {
  return Object.values(PROVIDERS)
}

export function isKnownProvider(id: string): boolean {
  return id in PROVIDERS
}

export type { ProviderAdapter, ChatMessage, CompletionRequest, CompletionResult } from './types'
