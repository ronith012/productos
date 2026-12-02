import { useEffect, useState } from 'react'
import type { WorkspaceInfo } from '@shared/ipc'
import { WorkspacePicker } from './components/WorkspacePicker'
import { SourceList } from './components/SourceList'
import { SearchPanel } from './components/SearchPanel'
import { AssistantPanel } from './components/AssistantPanel'

export function App(): JSX.Element {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null)
  const [sourcesVersion, setSourcesVersion] = useState(0)

  if (!workspace) {
    return <WorkspacePicker onOpened={setWorkspace} />
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <strong>{workspace.name}</strong>
          <span className="muted"> — {workspace.path}</span>
        </div>
        <button onClick={() => setWorkspace(null)}>Switch workspace</button>
      </header>
      <main className="app-main">
        <SourceList onChange={() => setSourcesVersion((v) => v + 1)} />
        <SearchPanel sourcesVersion={sourcesVersion} />
        <AssistantPanel key={sourcesVersion} />
      </main>
    </div>
  )
}
