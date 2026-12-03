import { useRef, useState } from 'react'
import type { AskResult, ProviderStatus, SearchResultItem } from '@shared/ipc'
import { ContextPicker } from './ContextPicker'

interface Turn {
  id: number
  question: string
  result?: AskResult
  error?: string
}

export function ChatPanel({ providerStatus }: { providerStatus: ProviderStatus | null }): JSX.Element {
  const [question, setQuestion] = useState('')
  const [selected, setSelected] = useState<SearchResultItem[]>([])
  const [showContext, setShowContext] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [asking, setAsking] = useState(false)
  const nextId = useRef(0)

  const canAsk = providerStatus?.configured && question.trim().length > 0 && !asking

  async function ask(): Promise<void> {
    if (!canAsk) return
    const q = question.trim()
    const id = nextId.current++
    setTurns((t) => [...t, { id, question: q }])
    setQuestion('')
    setAsking(true)
    try {
      const result = await window.productOS.ask(q, selected.map((s) => s.chunkId))
      setTurns((t) => t.map((turn) => (turn.id === id ? { ...turn, result } : turn)))
    } catch (err) {
      setTurns((t) => t.map((turn) => (turn.id === id ? { ...turn, error: String(err) } : turn)))
    } finally {
      setAsking(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void ask()
    }
  }

  return (
    <div className="chat-panel">
      {!providerStatus?.configured && (
        <p className="warning">Connect an AI provider above before asking a question.</p>
      )}

      <div className="chat-transcript">
        {turns.length === 0 && (
          <p className="muted chat-empty">
            Ask about your indexed sources. Answers are grounded in cited excerpts, never the whole
            corpus.
          </p>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="chat-turn">
            <div className="chat-bubble chat-bubble-user">{turn.question}</div>
            {turn.error ? (
              <p className="error">{turn.error}</p>
            ) : turn.result ? (
              <div className="chat-bubble chat-bubble-assistant">
                {turn.result.coverage === 'none' ? (
                  <p className="warning">
                    Insufficient context: no evidence was sent, so this answer is not grounded.
                  </p>
                ) : (
                  <span className="badge badge-indexed">
                    grounded in {turn.result.citations.length} excerpt(s)
                  </span>
                )}
                <p className="answer-text">{turn.result.answer}</p>
                {turn.result.citations.length > 0 && (
                  <ul className="citations">
                    {turn.result.citations.map((c) => (
                      <li key={c.chunkId}>
                        [{c.n}] {c.relativePath}
                        {c.location ? ` — ${c.location}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="chat-bubble chat-bubble-assistant chat-bubble-pending">Thinking…</div>
            )}
          </div>
        ))}
      </div>

      <div className="chat-composer">
        <button type="button" className="link-button" onClick={() => setShowContext((v) => !v)}>
          {showContext ? 'Hide context picker' : `Context (${selected.length} selected)`}
        </button>
        {showContext && <ContextPicker selected={selected} onChange={setSelected} />}

        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask about your indexed sources… (Enter to send, Shift+Enter for a new line)"
          rows={2}
        />
        <button type="button" onClick={ask} disabled={!canAsk}>
          {asking ? 'Asking…' : 'Ask'}
        </button>
      </div>
    </div>
  )
}
