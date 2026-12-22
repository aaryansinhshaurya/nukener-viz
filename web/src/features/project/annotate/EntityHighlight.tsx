import type { ReactNode } from 'react'
import type { Entity } from '../../../api/types'
import { ontologyColor } from '../../../lib/ontologyColors'

export function EntityHighlight({ entity, hidden, selected, onSelect, children }: {
  entity: Entity; hidden: boolean; selected: boolean; onSelect: (id: string) => void; children: ReactNode
}) {
  const verdict = entity.current_review?.verdict?.toLowerCase() || 'none'
  return <span className={'entity verdict-' + verdict + (hidden ? ' entity-hidden' : '')} data-eid={entity.id}
    data-type={entity.label} data-color={ontologyColor(entity.label)} role={hidden ? undefined : 'button'}
    tabIndex={hidden ? undefined : 0} aria-controls={hidden ? undefined : 'entityReview'}
    aria-expanded={hidden ? undefined : selected}
    onClick={event => {
      if (hidden) return
      event.stopPropagation()
      onSelect(entity.id)
    }}
    onKeyDown={event => {
      if (hidden || event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
      event.preventDefault()
      event.stopPropagation()
      onSelect(entity.id)
    }}>{children}</span>
}
