import { useEffect, useState } from 'react'
import type { ArtifactRecord, ArtifactTypeInfo, CitationRef, ProviderStatus, SearchResultItem } from '@shared/ipc'
import { ContextPicker } from './ContextPicker'

export function ArtifactsPanel({ providerStatus }: { providerStatus: ProviderStatus | null }): JSX.Element {
  const [types, setTypes] = useState<ArtifactTypeInfo[]>([])
  const [type, setType] = useState('')
  const [topic, setTopic] = useState('')
  const [selected, setSelected] = useState<SearchResultItem[]>([])
  const [content, setContent] = useState('')
  const [title, setTitle] = useState('')
  const [citations, setCitations] = useState<CitationRef[]>([])
  const [coverage, setCoverage] = useState<'grounded' | 'none' | null>(null)
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([])
  const [viewing, setViewing] = useState<{ title: string; content: string } | null>(null)

  useEffect(() => {
    void window.productOS.listArtifactTypes().then((t) => {
      setTypes(t)
      if (t.length > 0) setType(t[0].id)
    })
    void refreshArtifacts()
  }, [])

  async function refreshArtifacts(): Promise<void> {
    setArtifacts(await window.productOS.listArtifacts())
  }

  const canGenerate = providerStatus?.configured && type && topic.trim().length > 0 && !generating

  async function generate(): Promise<void> {
    if (!canGenerate) return
    setGenerating(true)
    setError(null)
    try {
      const result = await window.productOS.generateArtifact(
        type,
        topic.trim(),
        selected.map((s) => s.chunkId)
      )
      setContent(result.content)
      setCitations(result.citations)
      setCoverage(result.coverage)
      if (!title) setTitle(topic.trim())
    } catch (err) {
      setError(String(err))
    } finally {
      setGenerating(false)
    }
  }

  async function save(): Promise<void> {
    if (title.trim().length === 0 || content.trim().length === 0) return
    setSaving(true)
    setError(null)
    try {
      await window.productOS.saveArtifact({
        title: title.trim(),
        type,
        content,
        prompt: topic.trim(),
        sourcePaths: selected.map((s) => s.relativePath)
      })
      await refreshArtifacts()
    } catch (err) {
      setError(String(err))
    } finally {
      setSaving(false)
    }
  }

  async function openArtifact(a: ArtifactRecord): Promise<void> {
    const text = await window.productOS.readArtifact(a.id)
    setViewing({ title: a.title, content: text })
  }

  return (
    <div className="artifacts-panel">
      {!providerStatus?.configured && (
        <p className="warning">Connect an AI provider above before generating an artifact.</p>
      )}

      <label className="field-label" htmlFor="artifact-type">
        Artifact type
      </label>
      <select id="artifact-type" value={type} onChange={(e) => setType(e.target.value)}>
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>

      <label className="field-label" htmlFor="artifact-topic">
        Topic
      </label>
      <input
        id="artifact-topic"
        type="text"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        placeholder="e.g. Onboarding friction for new teams"
      />

      <h3>Context to send</h3>
      <ContextPicker selected={selected} onChange={setSelected} />

      <button type="button" onClick={generate} disabled={!canGenerate}>
        {generating ? 'Generating…' : 'Generate'}
      </button>

      {error && <p className="error">{error}</p>}

      {coverage && (
        <div className="answer">
          {coverage === 'none' ? (
            <p className="warning">Insufficient context: no evidence was sent, so this draft is not grounded.</p>
          ) : (
            <span className="badge badge-indexed">grounded in {citations.length} excerpt(s)</span>
          )}
          {citations.length > 0 && (
            <ul className="citations">
              {citations.map((c) => (
                <li key={c.chunkId}>
                  [{c.n}] {c.relativePath}
                  {c.location ? ` — ${c.location}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {content && (
        <>
          <label className="field-label" htmlFor="artifact-content">
            Draft (editable)
          </label>
          <textarea id="artifact-content" value={content} onChange={(e) => setContent(e.target.value)} rows={12} />

          <label className="field-label" htmlFor="artifact-title">
            Title
          </label>
          <input id="artifact-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />

          <button type="button" onClick={save} disabled={saving || title.trim().length === 0}>
            {saving ? 'Saving…' : 'Save artifact'}
          </button>
        </>
      )}

      <h3>Saved artifacts</h3>
      {artifacts.length === 0 && <p className="muted">No artifacts saved yet.</p>}
      <ul className="artifact-list">
        {artifacts.map((a) => (
          <li key={a.id}>
            <button type="button" className="link-button" onClick={() => openArtifact(a)}>
              {a.title}
            </button>
            <span className="muted"> — {a.type} — {a.relativePath}</span>
          </li>
        ))}
      </ul>

      {viewing && (
        <div className="artifact-view">
          <div className="panel-header">
            <strong>{viewing.title}</strong>
            <button type="button" onClick={() => setViewing(null)}>
              Close
            </button>
          </div>
          <pre>{viewing.content}</pre>
        </div>
      )}
    </div>
  )
}
