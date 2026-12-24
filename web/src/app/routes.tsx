import { useEffect, useState } from 'react'
import { api, errorMessage, onSessionEnd } from '../api/client'
import type { InvitationPreview, ProjectSummary } from '../api/types'
import type { InviteState } from '../features/auth/AcceptInvite'
import { AuthPage } from '../features/auth/AuthPage'
import { Dashboard } from '../features/dashboard/Dashboard'
import { ProjectPage } from '../features/project/shell/ProjectPage'
import { useSession } from './providers'

function clearInviteToken() {
  const url = new URL(window.location.href)
  url.searchParams.delete('invite')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

export function App() {
  const { user, loading, restoreFailed, retryRestore, login, logout } = useSession()
  const [invite, setInvite] = useState<InviteState | undefined>(() => {
    const token = new URLSearchParams(window.location.search).get('invite')
    if (token) return { token }
  })
  const [current, setCurrent] = useState<{ project: ProjectSummary; notice?: string }>()
  const [focusProject, setFocusProject] = useState<string>()
  const [links, setLinks] = useState(new Map<string, string>())
  const inviteToken = invite?.token

  useEffect(() => onSessionEnd(() => {
    setCurrent(undefined)
    setFocusProject(undefined)
    setLinks(new Map())
  }), [])

  useEffect(() => {
    if (!inviteToken) return
    const controller = new AbortController()
    const search = new URLSearchParams({ token: inviteToken })
    void api<InvitationPreview>('/projects/invitations/preview?' + search, {
      auth: false, signal: controller.signal,
    }).then(preview => {
      if (!controller.signal.aborted) setInvite({ token: inviteToken, preview })
    }).catch(reason => {
      if (!controller.signal.aborted) setInvite({ token: inviteToken, error: errorMessage(reason) })
    })
    return () => controller.abort()
  }, [inviteToken])

  if (loading) return <div className="empty-state" role="status">Loading workspace…</div>
  if (restoreFailed) return <main className="empty-state">
    <p role="alert">Couldn’t restore your session. Try again when the API is available.</p>
    <button className="btn btn-primary" type="button" onClick={retryRestore}>Retry</button>{' '}
    <button className="btn btn-ghost" type="button" onClick={logout}>Log out</button>
  </main>
  if (!user) return <AuthPage invite={invite} onLogin={login} />
  if (current) return <ProjectPage key={current.project.id} project={current.project} user={user} initialNotice={current.notice}
    links={links} rememberLink={(id, url) => setLinks(existing => {
      const next = new Map(existing)
      if (url) next.set(id, url)
      else next.delete(id)
      return next
    })} onDashboard={focus => {
      setCurrent(undefined)
      setFocusProject(focus)
    }} onLogout={logout} />
  return <Dashboard user={user} invite={invite} focusProject={focusProject} onLogout={logout}
    onOpen={(project, notice) => { setFocusProject(undefined); setCurrent({ project, notice }) }}
    onAccept={() => { setInvite(undefined); clearInviteToken() }} />
}
