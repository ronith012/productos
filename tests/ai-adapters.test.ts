// Covers the two ProviderAdapter implementations' request shaping, response
// parsing, and the API-key redaction promise their error-handling makes --
// "never surface the API key in an error" is a comment in both anthropic.ts
// and openai.ts today, with nothing that would fail if it stopped being
// true. Mocks globalThis.fetch; neither adapter touches electron, so this
// needs none of the stubbing workspace.test.ts does.

import assert from 'node:assert/strict'
import { anthropicAdapter } from '../src/main/ai/anthropic'
import { openaiAdapter } from '../src/main/ai/openai'
import type { CompletionRequest } from '../src/main/ai/types'
import { describe, test } from './harness'

function baseRequest(overrides: Partial<CompletionRequest> = {}): CompletionRequest {
  return {
    apiKey: 'sk-secret-test-key',
    model: 'some-model',
    messages: [{ role: 'user', content: 'hello' }],
    ...overrides
  }
}

function mockFetchOnce(
  handler: (url: string, init: RequestInit) => { status: number; body: unknown } | { status: number; text: string }
): { restore: () => void; calls: Array<{ url: string; init: RequestInit }> } {
  const original = globalThis.fetch
  const calls: Array<{ url: string; init: RequestInit }> = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const result = handler(url, init)
    const isText = 'text' in result
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () => (isText ? result.text : JSON.stringify(result.body)),
      json: async () => (isText ? JSON.parse(result.text) : result.body)
    } as unknown as Response
  }) as typeof fetch
  return { restore: () => (globalThis.fetch = original), calls }
}

describe('anthropic adapter', () => {
  test('sends the API key, system prompt, and messages in Anthropic\'s shape', async () => {
    const mock = mockFetchOnce(() => ({ status: 200, body: { content: [{ type: 'text', text: 'hi there' }] } }))
    try {
      await anthropicAdapter.complete(baseRequest({ system: 'be helpful', maxTokens: 42 }))
      assert.equal(mock.calls.length, 1)
      const { url, init } = mock.calls[0]
      assert.equal(url, 'https://api.anthropic.com/v1/messages')
      assert.equal((init.headers as Record<string, string>)['x-api-key'], 'sk-secret-test-key')
      const body = JSON.parse(init.body as string)
      assert.equal(body.system, 'be helpful')
      assert.equal(body.max_tokens, 42)
      assert.deepEqual(body.messages, [{ role: 'user', content: 'hello' }])
    } finally {
      mock.restore()
    }
  })

  test('defaults max_tokens to 1024 when not provided', async () => {
    const mock = mockFetchOnce(() => ({ status: 200, body: { content: [] } }))
    try {
      await anthropicAdapter.complete(baseRequest())
      const body = JSON.parse(mock.calls[0].init.body as string)
      assert.equal(body.max_tokens, 1024)
    } finally {
      mock.restore()
    }
  })

  test('joins only text content blocks into the result', async () => {
    const mock = mockFetchOnce(() => ({
      status: 200,
      body: { content: [{ type: 'text', text: 'first' }, { type: 'tool_use' }, { type: 'text', text: 'second' }] }
    }))
    try {
      const result = await anthropicAdapter.complete(baseRequest())
      assert.equal(result.text, 'first\nsecond')
    } finally {
      mock.restore()
    }
  })

  test('on a non-ok response, redacts the API key from the thrown error message', async () => {
    const mock = mockFetchOnce(() => ({
      status: 401,
      text: 'invalid request, key sk-secret-test-key was rejected'
    }))
    try {
      await assert.rejects(
        () => anthropicAdapter.complete(baseRequest()),
        (err: Error) => {
          assert.match(err.message, /Anthropic API error \(401\)/)
          assert.ok(!err.message.includes('sk-secret-test-key'), `API key leaked into error: ${err.message}`)
          assert.match(err.message, /\[redacted\]/)
          return true
        }
      )
    } finally {
      mock.restore()
    }
  })
})

describe('openai adapter', () => {
  test('sends the API key as a Bearer token and folds system into the messages array', async () => {
    const mock = mockFetchOnce(() => ({ status: 200, body: { choices: [{ message: { content: 'hi there' } }] } }))
    try {
      await openaiAdapter.complete(baseRequest({ system: 'be helpful' }))
      const { init } = mock.calls[0]
      assert.equal((init.headers as Record<string, string>).authorization, 'Bearer sk-secret-test-key')
      const body = JSON.parse(init.body as string)
      assert.equal(body.system, undefined, 'openai has no top-level system field')
      assert.deepEqual(body.messages, [
        { role: 'system', content: 'be helpful' },
        { role: 'user', content: 'hello' }
      ])
    } finally {
      mock.restore()
    }
  })

  test('omits the system message entirely when no system prompt is given', async () => {
    const mock = mockFetchOnce(() => ({ status: 200, body: { choices: [] } }))
    try {
      await openaiAdapter.complete(baseRequest())
      const body = JSON.parse(mock.calls[0].init.body as string)
      assert.deepEqual(body.messages, [{ role: 'user', content: 'hello' }])
    } finally {
      mock.restore()
    }
  })

  test('reads the result text from choices[0].message.content', async () => {
    const mock = mockFetchOnce(() => ({ status: 200, body: { choices: [{ message: { content: '  hi there  ' } }] } }))
    try {
      const result = await openaiAdapter.complete(baseRequest())
      assert.equal(result.text, 'hi there')
    } finally {
      mock.restore()
    }
  })

  test('on a non-ok response, redacts the API key from the thrown error message', async () => {
    const mock = mockFetchOnce(() => ({
      status: 429,
      text: 'rate limited for key sk-secret-test-key'
    }))
    try {
      await assert.rejects(
        () => openaiAdapter.complete(baseRequest()),
        (err: Error) => {
          assert.match(err.message, /OpenAI API error \(429\)/)
          assert.ok(!err.message.includes('sk-secret-test-key'), `API key leaked into error: ${err.message}`)
          return true
        }
      )
    } finally {
      mock.restore()
    }
  })
})
