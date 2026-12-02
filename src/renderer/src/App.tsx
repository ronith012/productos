import { useEffect, useState } from 'react'
import type { WorkspaceInfo } from '@shared/ipc'
import { WorkspacePicker } from './components/WorkspacePicker'
import { SourceList } from './components/SourceList'
import { SearchPanel } from './components/SearchPanel'
import { AssistantPanel } from './components/AssistantPanel'

export function App(): JSX.Element {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null)
  const [sourcesVersion, setSourcesVersion] = useState(0)
  const [exportStatus, setExportStatus] = useState<string | null>(null)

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
      <main className="app-main">
        <SourceList onChange={() => setSourcesVersion((v) => v + 1)} />
        <SearchPanel sourcesVersion={sourcesVersion} />
        <AssistantPanel key={sourcesVersion} />
      </main>
    </div>
  )
}
