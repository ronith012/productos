import { useState } from 'react'
import type { ProviderInfo, ProviderStatus } from '@shared/ipc'

// Shown before a key is configured: a focused connect-the-agent step,
// deliberately separate from ProviderStatusBar's always-available settings
// so the Assistant panel reads as "set up the agent, then use it" rather
// than a form sitting permanently above the chat.
export function ProviderSetup({
  providers,
  status,
  onStatusChange,
  onSkip
}: {
  providers: ProviderInfo[]
  status: ProviderStatus
  onStatusChange: (status: ProviderStatus) => void
  onSkip: () => void
}): JSX.Element {
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  async function saveKey(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (apiKey.trim().length === 0) return
    setBusy(true)
    setError(null)
    try {
      await window.productOS.setApiKey(apiKey.trim())
      setApiKey('')
      onStatusChange(await window.productOS.getProviderStatus())
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!status.encryptionAvailable) {
    return (
      <div className="agent-setup">
        <p className="warning">
          OS-backed credential encryption is unavailable on this machine, so a key cannot be stored
          safely.
        </p>
        <button type="button" className="link-button" onClick={onSkip}>
          Continue without a key
        </button>
      </div>
    )
  }

  return (
    <div className="agent-setup">
      <div className="agent-setup-icon" aria-hidden="true">
        ✦
      </div>
      <h3>Connect your AI provider</h3>
      <p className="muted">
        Add a key once to unlock grounded questions and generated artifacts. Local search and
        source management already work without one, and nothing is sent to {status.providerName}{' '}
        until you explicitly ask something.
      </p>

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

      <form onSubmit={saveKey}>
        <label className="field-label" htmlFor="agent-setup-key">
          API key
        </label>
        <input
          id="agent-setup-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="sk-ant-…"
          autoComplete="off"
        />
        <button type="submit" disabled={busy || apiKey.trim().length === 0}>
          Connect
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      <button type="button" className="link-button" onClick={onSkip}>
        Skip for now — use local search only
      </button>

      <p className="muted agent-setup-footnote">
        The key is stored only in this OS's secure credential store and only ever leaves this
        device when you explicitly ask a question.
      </p>
    </div>
  )
}
