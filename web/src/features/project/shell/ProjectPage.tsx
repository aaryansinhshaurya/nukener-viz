import { useEffect, useMemo, useState } from 'react'
import { api, errorMessage, projectPath } from '../../../api/client'
import type { ProjectSummary, Review, User, Verdict } from '../../../api/types'
import { Dialog } from '../../../components/Dialog'
import type { ProjectTab } from '../../../components/Tabs'
import { useDocumentLock } from '../../../hooks/useDocumentLock'
import { useProjectSocket } from '../../../hooks/useProjectSocket'
import { EntityLegend } from '../annotate/EntityLegend'
import { AnalyticsTab } from '../analytics/AnalyticsTab'
import { EntityReviewDrawer } from '../annotate/EntityReviewDrawer'
import { entityGroups, entityKey } from '../annotate/entityGroups'
import { TextPane } from '../annotate/TextPane'
import { MetricsTab } from '../metrics/MetricsTab'
import { TeamTab } from '../team/TeamTab'
import { SaveVersionForm } from '../versions/SaveVersionForm'
import { VersionsTab } from '../versions/VersionsTab'
import { DocHeader } from './DocHeader'
import { SidebarDrawer } from './SidebarDrawer'
import { TopBar } from './TopBar'
import { useProjectData } from './useProjectData'

const sidebarKey = 'nfkd-viz-sidebar'

export function ProjectPage({ project, user, initialNotice, links, rememberLink, onDashboard, onLogout }: {
  project: ProjectSummary; user: User; initialNotice?: string
  links: ReadonlyMap<string, string>; rememberLink: (id: string, url?: string) => void
  onDashboard: (focus?: string) => void; onLogout: () => void
}) {
  const path = projectPath(project.id)
  const data = useProjectData(path, user.id)
  const role = data.meta?.role ?? null
  const canEdit = role === 'owner' || role === 'reviewer'
  const locks = useDocumentLock(path, data.doc, user.id, canEdit)
  const lock = data.doc ? locks.locks.get(data.doc) : undefined
  const [tab, setTab] = useState<ProjectTab>('annotate')
  const [sidebar, setSidebar] = useState(() => localStorage.getItem(sidebarKey) === 'open')
  const [filters, setFilters] = useState<Set<string>>(new Set())
  const [entityId, setEntityId] = useState<string | null>(null)
  const [savingReview, setSavingReview] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [quickSave, setQuickSave] = useState(false)
  const [versionRevision, setVersionRevision] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [notice, setNotice] = useState(initialNotice)
  const counts = useMemo(() => entityGroups(data.detail), [data.detail])
  const selected = entityId ? counts.entities.get(entityId) : undefined
  const drawerEntity = tab === 'annotate' && selected && !filters.has(selected.label) ? selected : undefined
  const mayReview = canEdit && lock?.locked_by === user.id && !leaving

  function resetVisibleDataset() {
    setTab(current => current === 'analytics' ? current : 'annotate')
    setFilters(new Set())
    setEntityId(null)
    data.resetDataset()
    setVersionRevision(value => value + 1)
  }

  const connected = useProjectSocket(data.meta ? path : null, event => {
    locks.acceptEvent(event)
    if (event.type === 'review') data.refresh(event.document_id)
    if (event.type === 'dataset_changed') {
      resetVisibleDataset()
      void locks.sync()
    }
  }, () => {
    void locks.sync()
    data.refresh()
  })

  useEffect(() => {
    if (!entityId) return
    function dismiss(event: MouseEvent) {
      if (event.target instanceof Element && !event.target.closest('.entity:not(.entity-hidden), #entityReview')) setEntityId(null)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setEntityId(null)
      document.querySelector<HTMLElement>('[data-eid="' + CSS.escape(entityId!) + '"]')?.focus({ preventScroll: true })
    }
    document.addEventListener('click', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [entityId])

  function selectDocument(id: string) {
    if (id === data.doc || leaving) return
    setEntityId(null)
    setReviewError('')
    setFilters(new Set())
    setTab('annotate')
    data.selectDocument(id)
  }

  async function leave(action: () => void) {
    if (leaving) return
    setLeaving(true)
    await locks.releaseCurrent()
    action()
  }

  async function review(verdict: Verdict) {
    if (!drawerEntity || !data.detail || !mayReview || savingReview) return
    const entity = drawerEntity
    const documentId = data.detail.id
    setSavingReview(true)
    setReviewError('')
    try {
      const result = await api<Review>(path + '/entities/' + entity.id + '/review', { method: 'POST', body: { verdict } })
      data.recordReview(documentId, entityKey(entity), result)
    } catch (reason) {
      setReviewError(errorMessage(reason))
      void locks.sync()
    } finally { setSavingReview(false) }
  }

  function saved() {
    setVersionRevision(value => value + 1)
    setQuickSave(false)
    setNotice('Version saved.')
  }

  const documentSummaries = data.documents.map(item => item.id === data.detail?.id
    ? { ...item, total_model_entities: counts.total, reviewed_model_entities: counts.reviewed } : item)

  return <div className="shell" id="appShell">
    <TopBar name={data.meta?.name ?? project.name} user={user} open={sidebar} connected={connected}
      counts={{ documents: data.documents.length, entities: counts.total, types: counts.labels.size }} busy={leaving}
      onSidebar={() => {
        localStorage.setItem(sidebarKey, sidebar ? 'closed' : 'open')
        setSidebar(!sidebar)
      }}
      onSave={canEdit ? () => setQuickSave(true) : undefined}
      onDashboard={() => void leave(onDashboard)} onLogout={() => void leave(onLogout)} />
    <div className={'body-row' + (sidebar ? '' : ' sidebar-collapsed')}>
      <SidebarDrawer open={sidebar} documents={documentSummaries} locks={locks.locks} current={data.doc} userId={user.id}
        onSelect={selectDocument} legend={data.detail && <EntityLegend labels={counts.labels} hidden={filters}
          onChange={next => {
            if (selected && next.has(selected.label)) setEntityId(null)
            setFilters(next)
          }} />} />
      <main className="main">
        <div className="glass main-card">
          <DocHeader detail={tab === 'analytics' ? null : data.detail} counts={counts} lock={lock} userId={user.id} role={role} tab={tab}
            busy={locks.busy || leaving} onLock={unlock => void locks.changeLock(unlock)} onTab={next => {
              setEntityId(null)
              setTab(next)
            }} />
          <div className="main-content">
            <div className="main-body" key={tab + ':' + data.doc}>
              {notice && <div className="status-banner" role="status">{notice}
                <button className="btn-tiny" type="button" aria-label="Dismiss message" onClick={() => setNotice(undefined)}>×</button>
              </div>}
              {(data.error || locks.error) && <p className="error-text" role="alert">{data.error || locks.error}</p>}
              {tab === 'annotate' && (data.detail
                ? <TextPane document={data.detail} hiddenLabels={filters} selected={drawerEntity?.id ?? null} onSelect={id => {
                  setEntityId(id)
                  setReviewError('')
                }} />
                : data.detailError ? <p className="error-text" role="alert">{data.detailError}</p>
                : !data.loaded || data.doc ? <div className="empty-state">Loading document…</div>
                : !data.error && <div className="empty-state empty-project">
                  <h2>No dataset yet</h2>
                  {role === 'owner' ? <><p>Choose a CSV, JSON, or JSONL file from the project card on the dashboard.</p>
                    <button className="btn btn-primary" type="button" onClick={() => void leave(() => onDashboard(project.id))}>Dashboard →</button></>
                    : <p>The project owner can add a dataset.</p>}
                </div>)}
              {tab === 'metrics' && <MetricsTab project={path} doc={data.doc} revision={data.coverageRevision} />}
              {tab === 'analytics' && <AnalyticsTab project={path} projectId={project.id} revision={data.coverageRevision} />}
              {tab === 'team' && data.meta && <TeamTab project={path} ownerId={data.meta.ownerId} isOwner={role === 'owner'}
                links={links} rememberLink={rememberLink} />}
              {tab === 'versions' && <VersionsTab project={path} isOwner={role === 'owner'} canEdit={canEdit}
                revision={versionRevision} onSaved={saved} onReverted={result => {
                  setNotice('Reverted: ' + result.documents_restored + ' documents, ' + result.chunks_restored + ' chunks, ' +
                    result.entities_restored + ' entities, and ' + result.reviews_restored + ' reviews restored.')
                  resetVisibleDataset()
                  void locks.sync()
                }} />}
            </div>
            {drawerEntity && <EntityReviewDrawer entity={drawerEntity} editable={mayReview} saving={savingReview} error={reviewError}
              onReview={verdict => void review(verdict)} onClose={() => {
                setEntityId(null)
                document.querySelector<HTMLElement>('[data-eid="' + CSS.escape(drawerEntity.id) + '"]')?.focus({ preventScroll: true })
              }} />}
          </div>
        </div>
      </main>
    </div>
    {quickSave && <Dialog title="💾 Save version" onClose={() => setQuickSave(false)}>
      <p className="modal-desc">Save a checkpoint of the current review state for this project.</p>
      <SaveVersionForm project={path} onSaved={saved} onCancel={() => setQuickSave(false)} />
    </Dialog>}
  </div>
}
