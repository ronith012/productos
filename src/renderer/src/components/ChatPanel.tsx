import { useState } from 'react'
import type { AskResult, ProviderStatus, SearchResultItem } from '@shared/ipc'
import { ContextPicker } from './ContextPicker'

export function ChatPanel({ providerStatus }: { providerStatus: ProviderStatus | null }): JSX.Element {
  const [question, setQuestion] = useState('')
  const [selected, setSelected] = useState<SearchResultItem[]>([])
  const [result, setResult] = useState<AskResult | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canAsk = providerStatus?.configured && question.trim().length > 0 && !asking

  async function ask(): Promise<void> {
    if (!canAsk) return
    setAsking(true)
    setError(null)
    setResult(null)
    try {
      setResult(await window.productOS.ask(question.trim(), selected.map((s) => s.chunkId)))
    } catch (err) {
      setError(String(err))
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="chat-panel">
      {!providerStatus?.configured && (
        <p className="warning">Set an API key above before asking a question.</p>
      )}

      <label className="field-label" htmlFor="chat-question">
        Question
      </label>
      <textarea
        id="chat-question"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="What should I ask about the selected context?"
        rows={3}
      />

      <h3>Context to send</h3>
      <ContextPicker selected={selected} onChange={setSelected} />

      <button type="button" onClick={ask} disabled={!canAsk}>
        {asking ? 'Asking…' : 'Ask'}
      </button>

      {error && <p className="error">{error}</p>}

      {result && (
        <div className="answer">
          {result.coverage === 'none' ? (
            <p className="warning">Insufficient context: no evidence was sent, so this answer is not grounded.</p>
          ) : (
            <span className="badge badge-indexed">grounded in {result.citations.length} excerpt(s)</span>
          )}
          <p className="answer-text">{result.answer}</p>
          {result.citations.length > 0 && (
            <ul className="citations">
              {result.citations.map((c) => (
                <li key={c.chunkId}>
                  [{c.n}] {c.relativePath}
                  {c.location ? ` — ${c.location}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
