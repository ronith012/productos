import { useEffect, useState } from 'react'
import type { WorkspaceInfo } from '@shared/ipc'

export function WorkspacePicker({
  onOpened
}: {
  onOpened: (workspace: WorkspaceInfo) => void
}): JSX.Element {
  const [recent, setRecent] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.productOS.getRecentWorkspaces().then(setRecent)
  }, [])

  async function createNew(): Promise<void> {
    setError(null)
    const dir = await window.productOS.pickWorkspaceDirectory()
    if (!dir) return
    setBusy(true)
    try {
      onOpened(await window.productOS.createWorkspace(dir))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function openExisting(dir: string): Promise<void> {
    setError(null)
    setBusy(true)
    try {
      onOpened(await window.productOS.openWorkspace(dir))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function importBackup(): Promise<void> {
    setError(null)
    setBusy(true)
    try {
      const workspace = await window.productOS.importWorkspace()
      if (workspace) onOpened(workspace)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="picker">
      <h1>ProductOS</h1>
      <p className="muted">
        A local, grounded workspace for product context. Your source files and index stay on this
        device unless you explicitly send an excerpt to an AI provider.
      </p>
      <button disabled={busy} onClick={createNew}>
        Open or create a workspace folder…
      </button>
      <button disabled={busy} onClick={importBackup}>
        Restore from a backup…
      </button>
      {recent.length > 0 && (
        <div className="recent">
          <h2>Recent</h2>
          <ul>
            {recent.map((dir) => (
              <li key={dir}>
                <button disabled={busy} onClick={() => openExisting(dir)}>
                  {dir}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
