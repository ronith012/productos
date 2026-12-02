export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface CompletionRequest {
  apiKey: string
  model: string
  system?: string
  messages: ChatMessage[]
  maxTokens?: number
  signal?: AbortSignal
}

export interface CompletionResult {
  text: string
}

// Keeps provider-specific request/response shapes and endpoints out of the
// rest of the app, and keeps every outbound AI call in the main process —
// never in the renderer.
export interface ProviderAdapter {
  id: string
  displayName: string
  defaultModel: string
  complete(request: CompletionRequest): Promise<CompletionResult>
}
