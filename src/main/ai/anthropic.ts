import type { CompletionRequest, CompletionResult, ProviderAdapter } from './types'

const API_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'
const DEFAULT_TIMEOUT_MS = 60_000

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  displayName: 'Anthropic',
  defaultModel: 'claude-sonnet-4-5',

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': request.apiKey,
        'anthropic-version': ANTHROPIC_VERSION
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxTokens ?? 1024,
        system: request.system,
        messages: request.messages.map((m) => ({ role: m.role, content: m.content }))
      }),
      signal
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      // Never surface the API key in an error; redact anything resembling it.
      const redacted = body.replace(request.apiKey, '[redacted]')
      throw new Error(`Anthropic API error (${response.status}): ${redacted.slice(0, 500)}`)
    }

    const data = (await response.json()) as { content?: Array<{ type: string; text?: string }> }
    const text = (data.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n')
      .trim()

    return { text }
  }
}
