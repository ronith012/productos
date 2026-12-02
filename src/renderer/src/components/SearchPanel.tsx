import { useState } from 'react'
import type { SearchResultItem } from '@shared/ipc'

export function SearchPanel({ sourcesVersion }: { sourcesVersion: number }): JSX.Element {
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

  return (
    <section className="panel" key={sourcesVersion}>
      <h2>Search context</h2>
      <form onSubmit={runSearch} className="search-form">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="What do we know about…"
        />
        <button type="submit" disabled={loading}>
          Search
        </button>
      </form>

      {results !== null && results.length === 0 && (
        <p className="muted">Insufficient context: no indexed source matched this query.</p>
      )}

      {results && results.length > 0 && (
        <ul className="results">
          {results.map((r) => (
            <li key={r.chunkId}>
              <div className="result-citation">
                {r.relativePath}
                {r.location ? ` — ${r.location}` : ''}
              </div>
              <p>{r.snippet}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
