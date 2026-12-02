import { useState } from 'react'
import type { ProviderStatus } from '@shared/ipc'
import { ProviderSettings } from './ProviderSettings'
import { ChatPanel } from './ChatPanel'
import { ArtifactsPanel } from './ArtifactsPanel'

type Tab = 'chat' | 'artifacts'

export function AssistantPanel(): JSX.Element {
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null)
  const [tab, setTab] = useState<Tab>('chat')

  return (
    <section className="panel assistant-panel">
      <h2>Assistant</h2>
      <ProviderSettings status={providerStatus} onStatusChange={setProviderStatus} />

      <div className="tabs">
        <button
          type="button"
          className={tab === 'chat' ? 'tab-active' : ''}
          onClick={() => setTab('chat')}
        >
          Chat
        </button>
        <button
          type="button"
          className={tab === 'artifacts' ? 'tab-active' : ''}
          onClick={() => setTab('artifacts')}
        >
          Artifacts
        </button>
      </div>

      {tab === 'chat' ? <ChatPanel providerStatus={providerStatus} /> : <ArtifactsPanel providerStatus={providerStatus} />}
    </section>
  )
}
