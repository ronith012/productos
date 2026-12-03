import { useCallback, useEffect, useState } from 'react'
import type { RescanSummary, SourceRecord } from '@shared/ipc'

export function SourceList({ onChange }: { onChange: () => void }): JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [sources, setSources] = useState<SourceRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [lastRescan, setLastRescan] = useState<RescanSummary | null>(null)
  const [addErrors, setAddErrors] = useState<{ path: string; reason: string }[]>([])

  const refresh = useCallback(async () => {
    setSources(await window.productOS.listSources())
    onChange()
  }, [onChange])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function addSources(): Promise<void> {
    const paths = await window.productOS.pickSourcePaths()
    if (paths.length === 0) return
    setLoading(true)
    try {
      const result = await window.productOS.addSources(paths)
      setAddErrors(result.skipped)
      await refresh()
    } finally {
      setLoading(false)
    }
  }

  async function removeSource(id: string): Promise<void> {
    setLoading(true)
    try {
      await window.productOS.removeSource(id)
      await refresh()
    } finally {
      setLoading(false)
    }
  }

  async function rescan(): Promise<void> {
    setLoading(true)
    try {
      setLastRescan(await window.productOS.rescan())
      await refresh()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="sidebar-section">
      <button
        className="sidebar-section-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span>Sources</span>
        <span className="sidebar-section-count">{sources.length}</span>
      </button>

      {expanded && (
        <div className="sidebar-section-body">
          <div className="actions">
            <button disabled={loading} onClick={addSources}>
              Add files / folder…
            </button>
            <button disabled={loading} onClick={rescan}>
              Rescan
            </button>
          </div>

          {lastRescan && (
            <p className="muted">
              Rescan: {lastRescan.updated} updated, {lastRescan.removed} removed,{' '}
              {lastRescan.errored} errored.
            </p>
          )}

          {addErrors.length > 0 && (
            <div className="warning">
              <strong>Some files were not indexed:</strong>
              <ul>
                {addErrors.map((e) => (
                  <li key={e.path}>
                    {e.path} — {e.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sources.length === 0 ? (
            <p className="muted">No sources yet. Add Markdown, text, or PDF files to get started.</p>
          ) : (
            <ul className="source-simple-list">
              {sources.map((s) => (
                <li key={s.id}>
                  <div className="source-row-main">
                    <span className="source-name" title={s.path}>
                      {s.relativePath}
                    </span>
                    <StatusBadge status={s.status} error={s.error} />
                  </div>
                  <div className="source-row-meta">
                    <span className="muted">{s.chunkCount} chunks</span>
                    <button
                      className="link-button"
                      disabled={loading}
                      onClick={() => removeSource(s.id)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function StatusBadge({
  status,
  error
}: {
  status: SourceRecord['status']
  error: string | null
}): JSX.Element {
  const label =
    status === 'indexed'
      ? 'Indexed'
      : status === 'pending'
        ? 'Pending'
        : status === 'indexing'
          ? 'Indexing…'
          : status === 'unsupported'
            ? 'Unsupported'
            : 'Error'
  return (
    <span className={`badge badge-${status}`} title={error ?? undefined}>
      {label}
    </span>
  )
}
