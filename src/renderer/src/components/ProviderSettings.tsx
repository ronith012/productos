import { useEffect, useState } from 'react'
import type { ProviderInfo, ProviderStatus } from '@shared/ipc'

export function ProviderSettings({
  status,
  onStatusChange
}: {
  status: ProviderStatus | null
  onStatusChange: (status: ProviderStatus) => void
}): JSX.Element {
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Entering a key is optional — nothing else in the app depends on it, so
  // the form starts collapsed and the user can skip it and come back later.
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    window.productOS.listProviders().then(setProviders)
    void refresh()
  }, [])

  async function refresh(): Promise<void> {
    onStatusChange(await window.productOS.getProviderStatus())
  }

  async function switchProvider(providerId: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      // Each provider keeps its own stored key (see secrets.ts), so
      // switching never shows one provider's key as belonging to another.
      onStatusChange(await window.productOS.setSelectedProvider(providerId))
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function saveKey(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (apiKey.trim().length === 0) return
    setBusy(true)
    setError(null)
    try {
      await window.productOS.setApiKey(apiKey.trim())
      setApiKey('')
      await refresh()
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function clearKey(): Promise<void> {
    setBusy(true)
    try {
      await window.productOS.clearApiKey()
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  if (!status) return <p className="muted">Loading provider status…</p>

  const showForm = status.encryptionAvailable && (expanded || status.configured)

  return (
    <div className="provider-settings">
      {!status.encryptionAvailable && (
        <p className="warning">
          OS-backed credential encryption is unavailable on this machine, so a key cannot be stored safely.
        </p>
      )}

      {providers.length > 1 && (
        <label className="field-label">
          Provider
          <select
            value={status.providerId}
            disabled={busy}
            onChange={(e) => switchProvider(e.target.value)}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
      )}

      <p className="provider-status-line">
        Provider: <strong>{status.providerName}</strong> ({status.model}) —{' '}
        {status.configured ? (
          <span className="badge badge-indexed">key configured</span>
        ) : (
          <span className="badge badge-pending">no key set</span>
        )}
        {status.encryptionAvailable && !showForm && (
          <button type="button" className="link-button" onClick={() => setExpanded(true)}>
            Add API key
          </button>
        )}
      </p>

      {!status.configured && (
        <p className="muted">
          Optional — you can skip this and keep importing sources and using local search. Add a key
          whenever you're ready to ask grounded questions or generate artifacts.
        </p>
      )}

      {showForm && (
        <>
          <form onSubmit={saveKey} className="search-form">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-ant-…"
              autoComplete="off"
            />
            <button type="submit" disabled={busy}>
              Save key
            </button>
          </form>
          <div className="actions">
            {status.configured && (
              <button type="button" className="link-button" onClick={clearKey} disabled={busy}>
                Clear stored key
              </button>
            )}
            {!status.configured && (
              <button type="button" className="link-button" onClick={() => setExpanded(false)}>
                Skip for now
              </button>
            )}
          </div>
        </>
      )}

      {error && <p className="error">{error}</p>}

      <p className="muted">
        The key is stored only in this OS's secure credential store. No AI request is ever sent until you
        explicitly ask a question or generate an artifact below, and only the excerpts you select are included.
      </p>
    </div>
  )
}
