import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api/client'
import type { Project } from '../../api/types'
import { Dialog } from '../../components/Dialog'

export function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (project: Project) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) { setError('Enter a project name.'); return }
    setBusy(true)
    setError('')
    try {
      onCreated(await api<Project>('/projects', { method: 'POST', body: { name } }))
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <Dialog title="New project" busy={busy} onClose={onClose}>
    <form onSubmit={create}>
      <label className="field-label" htmlFor="newProjectName">Project name</label>
      <input className="field" id="newProjectName" name="name" placeholder="My NER Project" maxLength={255} required autoFocus />
      <div className="error-text" role="alert">{error}</div>
      <div className="dashboard-dialog-actions">
        <button className="btn btn-ghost" type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" id="createProjectButton" type="submit" disabled={busy}>Create project</button>
      </div>
    </form>
  </Dialog>
}
