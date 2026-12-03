import { useEffect, useState } from 'react'
import type { ProviderInfo, ProviderStatus } from '@shared/ipc'

// Replaces the old always-expanded settings form: once the agent is
// connected (or setup was skipped), this collapses to a one-line status the
// user can expand to change provider/model or manage the stored key.
export function ProviderStatusBar({
  providers,
  status,
  onStatusChange
}: {
  providers: ProviderInfo[]
  status: ProviderStatus
  onStatusChange: (status: ProviderStatus) => void
}): JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [modelInput, setModelInput] = useState(status.model)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setModelInput(status.model)
  }, [status.providerId, status.model])

  async function refresh(): Promise<void> {
    onStatusChange(await window.productOS.getProviderStatus())
  }

  async function switchProvider(providerId: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      onStatusChange(await window.productOS.setSelectedProvider(providerId))
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function saveModel(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onStatusChange(await window.productOS.setSelectedModel(modelInput))
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  async function resetModel(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      onStatusChange(await window.productOS.setSelectedModel(''))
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

  const currentProviderInfo = providers.find((p) => p.id === status.providerId)

  return (
    <div className="agent-status-bar">
      <button type="button" className="agent-status-summary" onClick={() => setExpanded((v) => !v)}>
        <span
          className={`agent-status-dot ${status.configured ? 'agent-status-dot-on' : 'agent-status-dot-off'}`}
        />
        <span className="agent-status-label">
          <strong>{status.providerName}</strong> · {status.model}
          {!status.configured && <span className="muted"> — no key set</span>}
        </span>
        <span className="muted">{expanded ? 'Hide' : 'Manage'}</span>
      </button>

      {expanded && (
        <div className="agent-status-detail">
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

          <form onSubmit={saveModel} className="search-form">
            <label className="field-label">
              Model
              <input
                type="text"
                value={modelInput}
                disabled={busy}
                onChange={(e) => setModelInput(e.target.value)}
                placeholder={currentProviderInfo?.defaultModel}
              />
            </label>
            <button type="submit" disabled={busy || modelInput.trim() === status.model}>
              Use this model
            </button>
          </form>
          {currentProviderInfo && status.model !== currentProviderInfo.defaultModel && (
            <button type="button" className="link-button" onClick={resetModel} disabled={busy}>
              Reset to default ({currentProviderInfo.defaultModel})
            </button>
          )}

          {status.configured ? (
            <button type="button" className="link-button" onClick={clearKey} disabled={busy}>
              Clear stored key
            </button>
          ) : (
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
          )}

          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  )
}
