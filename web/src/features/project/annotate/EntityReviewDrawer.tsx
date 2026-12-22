import { useEffect, useRef } from 'react'
import type { Entity, Verdict } from '../../../api/types'
import { ontologyColor } from '../../../lib/ontologyColors'
import { normalizedText } from './entityGroups'

export function EntityReviewDrawer({ entity, editable, saving, error, onClose, onReview }: {
  entity: Entity
  editable: boolean
  saving: boolean
  error: string
  onClose: () => void
  onReview: (verdict: Verdict) => void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  const selected = entity.id
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [selected])
  const review = entity.current_review
  const verdict = review?.verdict
  const message = verdict ? verdict + ' · ' + review.reviewer_name : 'Unreviewed'

  function reviewAs(value: Verdict) {
    title.current?.focus({ preventScroll: true })
    onReview(value)
  }

  return <aside className="entity-review" id="entityReview" aria-labelledby="entityReviewTitle">
    <div className="entity-review-header">
      <h2 id="entityReviewTitle" ref={title} tabIndex={-1}>Entity review</h2>
      <button type="button" className="btn-tiny" onClick={onClose} aria-label="Close entity review">×</button>
    </div>
    <dl className="entity-review-details" tabIndex={0}>
      <div><dt>Original text</dt><dd>{entity.text}</dd></div>
      <div><dt>Normalized text</dt><dd>{normalizedText(entity)}</dd></div>
      <div><dt>Entity class</dt><dd><span className="entity-class-chip" id="reviewClass" data-color={ontologyColor(entity.label)}>{entity.label}</span></dd></div>
      <div><dt>Confidence score</dt><dd>{entity.confidence_score ?? 'Unavailable'}</dd></div>
    </dl>
    <div className="entity-review-decision">
      <p className={'review-status' + (verdict && !saving ? ' verdict-' + verdict.toLowerCase() : '')} aria-live="polite">
        {saving ? 'Saving…' : message + (editable ? '' : ' · Read-only')}
      </p>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="entity-review-actions">
        {verdict
          ? <button className="review-action" type="button" disabled={!editable || saving} onClick={() => reviewAs(null)}>Undo</button>
          : <>
            <button className="review-action verdict-tp" type="button" aria-label="TP, true positive" disabled={!editable || saving} onClick={() => reviewAs('TP')}>TP</button>
            <button className="review-action verdict-fp" type="button" aria-label="FP, false positive" disabled={!editable || saving} onClick={() => reviewAs('FP')}>FP</button>
          </>}
      </div>
    </div>
  </aside>
}
