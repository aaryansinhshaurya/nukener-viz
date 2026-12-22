import type { DocumentDetail, LockHolder, Role } from '../../../api/types'
import { ProgressBar } from '../../../components/ProgressBar'
import { Tabs, type ProjectTab } from '../../../components/Tabs'

export function DocHeader({ detail, counts, lock, userId, role, tab, busy, onLock, onTab }: {
  detail: DocumentDetail | null
  counts: { total: number; mentions: number; reviewed: number }
  lock?: LockHolder
  userId: string
  role: Role | null
  tab: ProjectTab
  busy: boolean
  onLock: (unlock: boolean) => void
  onTab: (tab: ProjectTab) => void
}) {
  const mine = lock?.locked_by === userId
  const canChangeLock = role === 'owner' || (role === 'reviewer' && (mine || !lock))
  return <div className="main-header">
    {detail && <div className="mh-top">
      <div className="mh-title-block">
        <div className="mh-meta"><span className="meta-chip mono">{detail.doc_id_external}</span>
          {detail.source && <span className="meta-chip">{detail.source}</span>}</div>
        <h2 className="main-doc-title" id="mainDocTitle">{detail.cleaned_title || detail.doc_id_external}</h2>
      </div>
      {(lock || canChangeLock) && <div className="mh-lock">
        {lock && <span className={'lock-chip' + (mine ? ' mine' : '')}>{mine ? 'Locked by you' : 'Locked by ' + lock.locked_by_name}</span>}
        {canChangeLock && <button className={'toolbar-btn lock-action' + (lock && !mine ? ' danger' : '')} type="button" id="unlockBtn"
          disabled={busy} onClick={() => {
            if (lock && !mine && !window.confirm('Force unlock this document? ' + lock.locked_by_name + ' will lose their lock.')) return
            onLock(Boolean(lock))
          }}>{mine ? 'Unlock' : lock ? 'Force unlock' : 'Lock'}</button>}
      </div>}
    </div>}
    <div className="mh-bottom">
      {detail && <div className="mh-stats">
        <span className="badge">{counts.total} entities · {counts.mentions} mentions</span>
        <ProgressBar reviewed={counts.reviewed} total={counts.total} />
      </div>}
      <Tabs active={tab} onSelect={onTab} />
    </div>
  </div>
}
