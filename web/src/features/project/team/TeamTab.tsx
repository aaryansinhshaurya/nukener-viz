import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../../api/client'
import type { Invitation, InvitationLink, Member } from '../../../api/types'
import { ShareLink } from './ShareLink'

export function TeamTab({ project, ownerId, isOwner, links, rememberLink }: {
  project: string; ownerId: string; isOwner: boolean
  links: ReadonlyMap<string, string>; rememberLink: (id: string, url?: string) => void
}) {
  const [members, setMembers] = useState<Member[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [revision, setRevision] = useState(0)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    void Promise.all([
      api<Member[]>(project + '/members', options),
      isOwner ? api<Invitation[]>(project + '/invitations', options) : Promise.resolve([]),
    ]).then(([team, invites]) => {
      if (!controller.signal.aborted) { setMembers(team); setInvitations(invites) }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    }).finally(() => {
      if (!controller.signal.aborted) { setLoading(false); setBusy(false) }
    })
    return () => controller.abort()
  }, [project, isOwner, revision])

  async function update(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      setRevision(value => value + 1)
    } catch (reason) {
      setError(errorMessage(reason))
      setBusy(false)
    }
  }

  function share(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    void update(async () => {
      const link = await api<InvitationLink>(project + '/share-link', {
        method: 'POST', body: { email: String(fields.get('email')).trim(), role: fields.get('role') },
      })
      rememberLink(link.id, link.url)
      form.reset()
    })
  }

  function generate(id: string) {
    return update(async () => {
      const link = await api<InvitationLink>(project + '/invitations/' + id + '/link', { method: 'POST' })
      rememberLink(id, link.url)
    })
  }

  return <div id="teamPanel">
    {error && <p className="error-text" role="alert">{error}</p>}
    {loading && <div className="empty-state" role="status">Loading team…</div>}
    <div className="team-grid">
      {members.map(member => {
        const originalOwner = member.user_id === ownerId
        const name = member.user_name || member.user_email
        return <div className="team-member" key={member.id}>
          <div className="team-avatar">{name[0]?.toUpperCase() || '?'}</div>
          <div><div className="team-name">{name}</div><div className="team-role">{member.role}{originalOwner && ' · project owner'}</div></div>
          {isOwner && !originalOwner && <button className="btn btn-danger btn-tiny team-remove" type="button" disabled={busy}
            onClick={() => {
              if (window.confirm('Remove ' + name + ' from this project? They will immediately lose all access.')) {
                void update(() => api(project + '/members/' + member.id, { method: 'DELETE' }))
              }
            }}>Remove</button>}
        </div>
      })}
    </div>
    {isOwner && <>
      <form className="invite-form" onSubmit={share}>
        <h4>Share this project</h4>
        <p className="share-description">Choose a coworker’s email and role, then copy their private link and send it.</p>
        <div className="invite-row">
          <input className="field" name="email" type="email" placeholder="colleague@example.com" aria-label="Invite email" required />
          <select className="field" name="role" aria-label="Invite role" defaultValue="reviewer">
            <option value="reviewer">Reviewer</option><option value="viewer">Viewer</option><option value="owner">Owner</option>
          </select>
          <button className="btn btn-primary" type="submit" disabled={busy}>Create share link</button>
        </div>
      </form>
      <h4>Invitations</h4>
      {!loading && invitations.length === 0 && <div className="empty-state">No invitations yet.</div>}
      {invitations.map(invitation => {
        const { id } = invitation
        const url = links.get(id)
        return <div key={id}>
          <div className="invitation-row">
            <div><strong>{invitation.email}</strong> · {invitation.role}<br />
              <small>{invitation.status} · expires {new Date(invitation.expires_at).toLocaleDateString()}</small></div>
            {(invitation.status === 'pending' || invitation.status === 'expired') && <div className="btn-group">
              <button className="btn-tiny" type="button" disabled={busy} onClick={() => void generate(id)}>Generate link</button>
              {confirm === id ? <>
                <span>Revoke this invitation?</span>
                <button className="btn-tiny danger" type="button" disabled={busy} onClick={() => void update(async () => {
                  await api(project + '/invitations/' + id, { method: 'DELETE' })
                  rememberLink(id)
                  setConfirm(null)
                })}>Confirm revoke</button>
                <button className="btn-tiny" type="button" onClick={() => setConfirm(null)}>Cancel</button>
              </> : <button className="btn-tiny danger" type="button" disabled={busy} onClick={() => setConfirm(id)}>Revoke</button>}
            </div>}
          </div>
          {invitation.status === 'pending' && url && <ShareLink invitation={invitation} url={url} key={url} />}
        </div>
      })}
    </>}
  </div>
}
