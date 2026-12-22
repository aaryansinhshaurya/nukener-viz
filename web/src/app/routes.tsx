import { useEffect, useState } from 'react'
import { api, errorMessage, onSessionEnd } from '../api/client'
import type { InvitationPreview, ProjectSummary } from '../api/types'
import type { InviteState } from '../features/auth/AcceptInvite'
import { AuthPage } from '../features/auth/AuthPage'
import { Dashboard } from '../features/dashboard/Dashboard'
import { ProjectPage } from '../features/project/shell/ProjectPage'
import { useSession } from './providers'

function readToken(name: string) {
  return new URLSearchParams(window.location.search).get(name) || null
}

function clearToken(name: string) {
  const url = new URL(window.location.href)
  url.searchParams.delete(name)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

export function App() {
  const { user, loading, login, logout } = useSession()
  const [reset, setReset] = useState(() => readToken('reset'))
  const [invite, setInvite] = useState<InviteState | undefined>(() => {
    const token = readToken('invite')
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

  if (loading && !reset) return <div className="empty-state" role="status">Loading workspace…</div>
  if (!user || reset) return <AuthPage invite={invite} reset={reset} onLogin={login} onReset={() => {
    logout()
    clearToken('reset')
    setReset(null)
  }} />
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
    onAccept={() => { setInvite(undefined); clearToken('invite') }} />
}
