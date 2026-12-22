import { useId, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../../api/client'

export function SaveVersionForm({ project, onSaved, onCancel }: {
  project: string
  onSaved: () => void
  onCancel?: () => void
}) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const label = String(new FormData(form).get('label')).trim() || null
    setBusy(true)
    setError('')
    try {
      await api(project + '/versions', { method: 'POST', body: { label } })
      form.reset()
      onSaved()
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <form onSubmit={save}>
    {onCancel && <label className="field-label" htmlFor={id}>Version label <span className="opt">(optional)</span></label>}
    <div className={onCancel ? 'dashboard-dialog-actions' : 'version-toolbar'}>
      <input className="field version-label-input" id={id} name="label" aria-label="Version label (optional)"
        placeholder={onCancel ? 'e.g. First full pass' : 'Version label (optional)'} autoFocus={Boolean(onCancel)} />
      {onCancel && <button className="btn btn-ghost" type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
      <button className="btn btn-primary" type="submit" disabled={busy}>💾 Save version</button>
    </div>
    {error && <p className="error-text" role="alert">{error}</p>}
  </form>
}
