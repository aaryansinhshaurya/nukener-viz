import { useEffect, useState } from 'react'
import { api, errorMessage } from '../../../api/client'
import type { RevertResult, Version, VersionComparison } from '../../../api/types'
import { ConfirmDialog } from '../../../components/Dialog'
import { SaveVersionForm } from './SaveVersionForm'

export function VersionsTab({ project, isOwner, canEdit, revision, onSaved, onReverted }: {
  project: string; isOwner: boolean; canEdit: boolean; revision: number
  onSaved: () => void; onReverted: (result: RevertResult) => void
}) {
  const [versions, setVersions] = useState<Version[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<{ version: Version; hash: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void api<Version[]>(project + '/versions', { signal: controller.signal })
      .then(list => { if (!controller.signal.aborted) setVersions(list) })
      .catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => controller.abort()
  }, [project, revision])

  async function compare(version: Version) {
    setBusy(true)
    setError('')
    try {
      const comparison = await api<VersionComparison>(project + '/versions/' + version.id + '/compare?against=current')
      if (!comparison.current_hash) throw new Error('The current version could not be verified.')
      setConfirm({ version, hash: comparison.current_hash })
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  async function revert(version: Version, hash: string) {
    setConfirm(null)
    setBusy(true)
    try {
      const result = await api<RevertResult>(project + '/versions/' + version.id + '/revert', {
        method: 'POST', body: { expected_current_hash: hash },
      })
      onReverted(result)
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <div id="versionsPanel">
    {canEdit && <SaveVersionForm project={project} onSaved={onSaved} />}
    {error && <p className="error-text" role="alert">{error}</p>}
    <div className="version-list">
      {!versions && !error && <div className="empty-state">Loading versions…</div>}
      {versions?.length === 0 && <div className="empty-state">No saved versions yet.</div>}
      {versions?.map(version => <div className="version-row" key={version.id}>
        <div className="version-dot" />
        <div><div className="version-label">{version.label}</div>
          <div className="version-meta">by {version.created_by_name} · {new Date(version.created_at).toLocaleString()}</div></div>
        {isOwner && <div className="version-actions">
          <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void compare(version)}>Revert</button>
        </div>}
      </div>)}
    </div>
    {confirm && <ConfirmDialog title="Revert version?" danger
      message={'Revert the project to “' + confirm.version.label + '”? This replaces the current documents, entities, and reviews.'}
      onClose={() => setConfirm(null)} onConfirm={() => void revert(confirm.version, confirm.hash)} />}
  </div>
}
