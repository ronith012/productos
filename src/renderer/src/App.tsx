import { useCallback, useState } from 'react'
import type { WorkspaceInfo } from '@shared/ipc'
import { WorkspacePicker } from './components/WorkspacePicker'
import { Sidebar } from './components/Sidebar'
import { SearchPanel } from './components/SearchPanel'
import { AssistantPanel } from './components/AssistantPanel'

export function App(): JSX.Element {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null)
  const [sourcesVersion, setSourcesVersion] = useState(0)
  const [exportStatus, setExportStatus] = useState<string | null>(null)

  // Stable identity: SourceList's own effect depends on this callback (via
  // its useCallback'd `refresh`), so a new function here on every App render
  // would retrigger that effect every time, which bumps sourcesVersion,
  // which re-renders App, which recreates this inline callback -- an
  // infinite remount loop for AssistantPanel (which is keyed on
  // sourcesVersion), pegging a CPU core and leaving the Assistant panel
  // stuck on "Loading provider status" forever.
  const handleSourcesChanged = useCallback(() => setSourcesVersion((v) => v + 1), [])

  if (!workspace) {
    return <WorkspacePicker onOpened={setWorkspace} />
  }

  async function exportWorkspace(): Promise<void> {
    setExportStatus(null)
    try {
      const path = await window.productOS.exportWorkspace()
      if (path) setExportStatus(`Saved to ${path}`)
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <strong>{workspace.name}</strong>
          <span className="muted"> — {workspace.path}</span>
        </div>
        <div className="header-actions">
          {exportStatus && <span className="muted">{exportStatus}</span>}
          <button onClick={exportWorkspace}>Export workspace…</button>
          <button onClick={() => setWorkspace(null)}>Switch workspace</button>
        </div>
      </header>
      <div className="app-body">
        <Sidebar workspaceName={workspace.name} onSourcesChanged={handleSourcesChanged} />
        <main className="app-main">
          <SearchPanel sourcesVersion={sourcesVersion} />
          <AssistantPanel key={sourcesVersion} />
        </main>
      </div>
    </div>
  )
}
