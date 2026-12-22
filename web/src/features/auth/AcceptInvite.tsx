import { useState } from 'react'
import { api, errorMessage } from '../../api/client'
import type { InvitationPreview, User } from '../../api/types'

export type InviteState = { token: string; preview?: InvitationPreview; error?: string }

export function AcceptInvite({ invite, user, onLogout, onAccept }: {
  invite: InviteState; user: User; onLogout: () => void; onAccept: (name: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { preview } = invite
  if (!preview) return <div className="invite-preview warn" role="status">{invite.error || 'Loading invitation…'}</div>
  const matches = preview.email.toLowerCase() === user.email.toLowerCase()

  async function accept() {
    if (!preview) return
    setBusy(true)
    setError('')
    try {
      await api('/projects/invitations/accept', { method: 'POST', body: { token: invite.token } })
      onAccept(preview.project_name)
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <div className={'invite-preview' + (matches ? '' : ' warn')}>
    <strong>{matches ? 'Join ' + preview.project_name + '?' : 'Invitation to ' + preview.project_name}</strong>
    {matches
      ? <><p>{preview.role} access. The link expires {new Date(preview.expires_at).toLocaleDateString()}.</p>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={accept}>Accept invitation</button></>
      : <><p>This {preview.role} invitation is for {preview.email}. You are signed in as {user.email}.</p>
        <button className="btn btn-ghost" type="button" onClick={onLogout}>Switch account</button></>}
    <div className="status-line" role="status">{error}</div>
  </div>
}
