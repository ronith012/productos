import { SourceList } from './SourceList'

export function Sidebar({
  workspaceName,
  onSourcesChanged
}: {
  workspaceName: string
  onSourcesChanged: () => void
}): JSX.Element {
  return (
    <nav className="sidebar">
      <div className="sidebar-title">{workspaceName}</div>
      <SourceList onChange={onSourcesChanged} />
    </nav>
  )
}
