import { useState } from 'react'
import type { SearchResultItem } from '@shared/ipc'

// Shared by chat and artifact generation: local search (already free, no
// network) is reused to let the user see and choose exactly which excerpts
// will be sent to the AI provider. Nothing here calls the network.
export function ContextPicker({
  selected,
  onChange
}: {
  selected: SearchResultItem[]
  onChange: (items: SearchResultItem[]) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResultItem[] | null>(null)
  const [loading, setLoading] = useState(false)

  async function runSearch(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (query.trim().length === 0) {
      setResults(null)
      return
    }
    setLoading(true)
    try {
      setResults(await window.productOS.search(query))
    } finally {
      setLoading(false)
    }
  }

  function toggle(item: SearchResultItem): void {
    const isSelected = selected.some((s) => s.chunkId === item.chunkId)
    onChange(isSelected ? selected.filter((s) => s.chunkId !== item.chunkId) : [...selected, item])
  }

  return (
    <div className="context-picker">
      <form onSubmit={runSearch} className="search-form">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find excerpts to include as context…"
        />
        <button type="submit" disabled={loading}>
          Find
        </button>
      </form>

      {results !== null && results.length === 0 && <p className="muted">No matching excerpts.</p>}

      {results && results.length > 0 && (
        <ul className="context-results">
          {results.map((r) => (
            <li key={r.chunkId}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.some((s) => s.chunkId === r.chunkId)}
                  onChange={() => toggle(r)}
                />
                <span className="result-citation">
                  {r.relativePath}
                  {r.location ? ` — ${r.location}` : ''}
                </span>
                <p>{r.snippet}</p>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="context-selected">
        <strong>{selected.length}</strong> excerpt{selected.length === 1 ? '' : 's'} selected to send
        {selected.length > 0 && (
          <button type="button" className="link-button" onClick={() => onChange([])}>
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
