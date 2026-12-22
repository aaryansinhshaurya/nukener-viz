import { useEffect, useState } from 'react'
import { api, errorMessage, projectPath } from '../../api/client'
import type { Project, ProjectSummary, User } from '../../api/types'
import { ThemeButton } from '../../app/providers'
import { ConfirmDialog } from '../../components/Dialog'
import { AcceptInvite, type InviteState } from '../auth/AcceptInvite'
import { ProjectCard } from './ProjectCard'
import { NewProjectDialog } from './NewProjectDialog'
import { TrashList } from './TrashList'

export function Dashboard({ user, invite, focusProject, onOpen, onLogout, onAccept }: {
  user: User
  invite?: InviteState
  focusProject?: string
  onOpen: (project: ProjectSummary, notice?: string) => void
  onLogout: () => void
  onAccept: () => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [trash, setTrash] = useState<Project[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [archive, setArchive] = useState<ProjectSummary | null>(null)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [focusId, setFocusId] = useState(focusProject)

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    void Promise.allSettled([
      api<ProjectSummary[]>('/projects', options),
      api<Project[]>('/projects/deleted/mine', options),
    ]).then(([active, deleted]) => {
      if (controller.signal.aborted) return
      if (active.status === 'fulfilled') setProjects(active.value)
      else setError(errorMessage(active.reason))
      if (deleted.status === 'fulfilled') setTrash(deleted.value)
      else setError(errorMessage(deleted.reason))
      setLoading(false)
      setBusy(null)
    })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    if (!focusId || !projects.some(project => project.id === focusId)) return
    document.querySelector<HTMLButtonElement>('[data-project-action="upload"][data-project-id="' + CSS.escape(focusId) + '"]')?.focus()
    setFocusId(undefined)
  }, [projects, focusId])

  async function update(id: string, suffix: string, method: 'PUT' | 'POST' | 'DELETE', body?: object) {
    if (busy) return
    setBusy(id)
    setError('')
    try {
      await api(projectPath(id) + suffix, { method, body })
      setRevision(value => value + 1)
    } catch (reason) {
      setError(errorMessage(reason))
      setBusy(null)
    }
  }

  const sections = [
    { id: 'dashboardStarred', title: 'Starred projects', items: projects.filter(p => !p.archived_at && p.starred), empty: 'No starred projects.' },
    { id: 'dashboardProjects', title: 'Projects', items: projects.filter(p => !p.archived_at && !p.starred), empty: 'No projects in this section.' },
    { id: 'dashboardArchived', title: 'Archived', items: projects.filter(p => p.archived_at), empty: 'No archived projects.' },
  ]

  return <section className="dashboard" id="dashboardPage">
    <header className="dashboard-header">
      <div><div className="eyebrow brand-eyebrow">NFKD NER Review · Your workspace</div><h1>Welcome, {user.name.split(' ')[0]}</h1></div>
      <div className="dashboard-actions">
        <ThemeButton />
        <button className="btn btn-primary" type="button" onClick={() => setCreating(true)}>+ New project</button>
        <button className="btn btn-ghost" type="button" onClick={onLogout}>Log out</button>
      </div>
    </header>
    <div className="dashboard-content">
      {invite && <AcceptInvite invite={invite} user={user} onLogout={onLogout} onAccept={name => {
        onAccept()
        setNotice('Joined ' + name + '.')
        setRevision(value => value + 1)
      }} />}
      {notice && <div className="invite-preview" role="status">{notice}</div>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {loading && <p className="empty-state" role="status">Loading projects…</p>}
      {!loading && sections.map(section => <section key={section.id}>
        <h2>{section.title}</h2>
        <div className="dashboard-grid" id={section.id}>
          {!section.items.length && <p className="dashboard-empty">{section.empty}</p>}
          {section.items.map(project => <ProjectCard key={project.id} project={project} busy={busy !== null}
            open={message => onOpen(project, message)}
            star={() => void update(project.id, '/star', 'PUT', { starred: !project.starred })}
            archived={() => project.archived_at
              ? void update(project.id, '/archive', 'PUT', { archived: false })
              : setArchive(project)}
            remove={() => {
              if (window.confirm('Delete “' + project.name + '”? You can restore it for 30 days.')) void update(project.id, '', 'DELETE')
            }} />)}
        </div>
      </section>)}
      {!loading && <>
        <h2>Recently deleted</h2>
        <TrashList projects={trash} busy={busy} restore={id => void update(id, '/restore', 'POST')} />
      </>}
    </div>
    {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={project => {
      setCreating(false)
      setFocusId(project.id)
      setProjects(current => [{ ...project, role: 'owner', has_dataset: false }, ...current.filter(item => item.id !== project.id)])
      setRevision(value => value + 1)
    }} />}
    {archive && <ConfirmDialog title="Archive project?" message={'Archive “' + archive.name + '”? You can unarchive it at any time.'}
      onClose={() => setArchive(null)} onConfirm={() => {
        void update(archive.id, '/archive', 'PUT', { archived: true })
        setArchive(null)
      }} />}
  </section>
}
