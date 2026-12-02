import { anthropicAdapter } from './anthropic'
import type { ProviderAdapter } from './types'

// Single provider for MVP; the registry exists so adding a second adapter
// never touches the chat/artifact call sites, only this map.
const PROVIDERS: Record<string, ProviderAdapter> = {
  [anthropicAdapter.id]: anthropicAdapter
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

export type { ProviderAdapter, ChatMessage, CompletionRequest, CompletionResult } from './types'
