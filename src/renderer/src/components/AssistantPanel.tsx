import { useEffect, useState } from 'react'
import type { ProviderInfo, ProviderStatus } from '@shared/ipc'
import { ProviderSetup } from './ProviderSetup'
import { ProviderStatusBar } from './ProviderStatusBar'
import { ChatPanel } from './ChatPanel'
import { ArtifactsPanel } from './ArtifactsPanel'

type Tab = 'chat' | 'artifacts'

export function AssistantPanel(): JSX.Element {
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null)
  const [tab, setTab] = useState<Tab>('chat')
  // Once a key is configured this is moot; while unconfigured it lets the
  // user dismiss the connect step and use local search/artifacts without one.
  const [setupSkipped, setSetupSkipped] = useState(false)

  useEffect(() => {
    window.productOS.listProviders().then(setProviders)
    window.productOS.getProviderStatus().then(setProviderStatus)
  }, [])

  const needsSetup = providerStatus !== null && !providerStatus.configured && !setupSkipped

  return (
    <section className="panel assistant-panel">
      <h2>Assistant</h2>

      {providerStatus === null ? (
        <p className="muted">Loading provider status…</p>
      ) : needsSetup ? (
        <ProviderSetup
          providers={providers}
          status={providerStatus}
          onStatusChange={setProviderStatus}
          onSkip={() => setSetupSkipped(true)}
        />
      ) : (
        <>
          <ProviderStatusBar
            providers={providers}
            status={providerStatus}
            onStatusChange={setProviderStatus}
          />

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

          {tab === 'chat' ? (
            <ChatPanel providerStatus={providerStatus} />
          ) : (
            <ArtifactsPanel providerStatus={providerStatus} />
          )}
        </>
      )}
    </section>
  )
}
