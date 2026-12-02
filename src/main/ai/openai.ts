import type { CompletionRequest, CompletionResult, ProviderAdapter } from './types'

const API_URL = 'https://api.openai.com/v1/chat/completions'
const DEFAULT_TIMEOUT_MS = 60_000

export const openaiAdapter: ProviderAdapter = {
  id: 'openai',
  displayName: 'OpenAI',
  defaultModel: 'gpt-4o-mini',

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout

    // OpenAI's Chat Completions API has no separate top-level `system` field
    // (unlike Anthropic's Messages API) — the system prompt is just the
    // first message in the same array, with role 'system'.
    const messages = [
      ...(request.system ? [{ role: 'system', content: request.system }] : []),
      ...request.messages.map((m) => ({ role: m.role, content: m.content }))
    ]

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${request.apiKey}`
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxTokens ?? 1024,
        messages
      }),
      signal
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      // Never surface the API key in an error; redact anything resembling it.
      const redacted = body.replace(request.apiKey, '[redacted]')
      throw new Error(`OpenAI API error (${response.status}): ${redacted.slice(0, 500)}`)
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const text = (data.choices?.[0]?.message?.content ?? '').trim()

    return { text }
  }
}
