import type { CSSProperties } from 'react'
import type { DocumentSummary, LockHolder } from '../../../api/types'

export function DocumentList({ documents, locks, current, userId, onSelect }: {
  documents: DocumentSummary[]
  locks: ReadonlyMap<string, LockHolder>
  current: string | null
  userId: string
  onSelect: (id: string) => void
}) {
  return <div className="doc-list" id="docList">
    {[...documents].sort((a, b) => a.doc_id_external.localeCompare(b.doc_id_external, undefined, { numeric: true }))
      .map(doc => {
        const id = doc.doc_id_external
        const lock = locks.get(id)
        const mine = lock?.locked_by === userId
        const name = doc.cleaned_title || id
        const lockLabel = mine ? 'Locked by you' : 'Locked by ' + lock?.locked_by_name
        const { total_model_entities: total, reviewed_model_entities: reviewed } = doc
        const complete = total > 0 && reviewed === total
        const fraction = total ? reviewed / total : 0
        const percent = complete ? 100 : Math.min(99, Math.round(fraction * 100))
        const description = total ? reviewed + ' of ' + total + ' reviewed (' + percent + '%)' : 'No entities to review'
        return <button key={id} className="doc-item" type="button" data-doc={id} aria-current={current === id}
          onClick={() => onSelect(id)}>
          <span className="doc-pip" aria-hidden="true" />
          <span className="doc-name" title={name}>{name}</span>
          {lock && <span className={'doc-lock' + (mine ? ' mine' : '')} title={lockLabel}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4m-4 4v2" />
            </svg>
            <span className="doc-row-sr">{lockLabel}</span>
          </span>}
          <span className="doc-progress">
            <span className={'doc-progress-track' + (complete ? ' complete' : '')} aria-hidden="true"
              style={{ '--doc-progress': fraction * 100 + '%' } as CSSProperties} />
            <span className="doc-progress-value" aria-hidden="true" title={description}>{total ? percent + '%' : '—'}</span>
            <span className="doc-row-sr">{description}</span>
          </span>
        </button>
      })}
  </div>
}
