import { Fragment, useMemo, type ReactNode } from 'react'
import type { DocumentDetail } from '../../../api/types'
import { buildChunkSpans, type Highlight } from '../../../lib/spans'
import { EntityHighlight } from './EntityHighlight'

export function TextPane({ document, hiddenLabels, selected, onSelect }: {
  document: DocumentDetail
  hiddenLabels: ReadonlySet<string>
  selected: string | null
  onSelect: (id: string) => void
}) {
  const chunks = useMemo(() => document.chunks.map(chunk => ({ chunk, ...buildChunkSpans(chunk) })), [document.chunks])

  function renderRange(text: string[], start: number, end: number, spans: Highlight[]): ReactNode {
    let cursor = start
    const nodes = spans.map(span => {
      const prefix = text.slice(cursor, span.start).join('')
      cursor = span.end
      return <Fragment key={span.entity.id}>
        {prefix}
        <EntityHighlight entity={span.entity} hidden={hiddenLabels.has(span.entity.label)}
          selected={selected === span.entity.id} onSelect={onSelect}>
          {renderRange(text, span.start, span.end, span.children)}
        </EntityHighlight>
      </Fragment>
    })
    return <>{nodes}{text.slice(cursor, end).join('')}</>
  }

  return <div id="chunkPane">
    {chunks.map(({ chunk, text, roots, extras }) => {
      const visibleExtras = extras.filter(entity => !hiddenLabels.has(entity.label))
      return <div className="sent-card" key={chunk.id}>
        {chunk.chunk_id_external !== document.doc_id_external && <div className="sent-meta">{chunk.chunk_id_external}</div>}
        <div className="sent-text">{renderRange(text, 0, text.length, roots)}</div>
        {visibleExtras.length > 0 && <div className="unlocated-list">
          <div className="unlocated-heading">Entities without an inline highlight</div>
          {visibleExtras.map(entity => <div className="unlocated-row" key={entity.id}>
            <EntityHighlight entity={entity} hidden={false} selected={selected === entity.id} onSelect={onSelect}>{entity.text}</EntityHighlight>
            <span className="unlocated-class">{entity.label}</span>
          </div>)}
        </div>}
      </div>
    })}
  </div>
}
