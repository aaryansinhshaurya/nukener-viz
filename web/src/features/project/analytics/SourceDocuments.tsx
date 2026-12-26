import { useState } from 'react'
import type { AnalyticsSource } from '../../../api/types'
import { count } from './format'

export function SourceDocuments({ sources }: { sources: AnalyticsSource[] }) {
  const [selected, setSelected] = useState('all')
  const key = (source: AnalyticsSource) => JSON.stringify(source.source)
  const selection = sources.find(source => key(source) === selected)
  const visible = selection ? [selection] : sources

  return <section className="analytics-panel" aria-labelledby="analytics-sources">
    <div className="analytics-section-header">
      <h3 id="analytics-sources">Documents by source</h3>
      {sources.length > 1 && <label>
        <span>Source</span>
        <select className="field" value={selection ? selected : 'all'} onChange={event => setSelected(event.target.value)}>
          <option value="all">All sources</option>
          {sources.map(source => <option key={key(source)} value={key(source)}>{source.source ?? 'Unspecified'}</option>)}
        </select>
      </label>}
    </div>
    {visible.map(source => <div className="analytics-source" key={key(source)}>
      <div className="analytics-source-heading"><h4>{source.source ?? 'Unspecified'}</h4>
        <span>{count(source.documents.length)} {source.documents.length === 1 ? 'document' : 'documents'}</span></div>
      <div className="metrics-scroll"><table className="metrics-table analytics-table" aria-label={(source.source ?? 'Unspecified') + ' documents'}>
        <thead><tr>{['Document ID', 'Title', 'Mentions', 'Reviewed / total normalized'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{source.documents.map(doc => <tr key={doc.doc_id_external}>
          <th scope="row">{doc.doc_id_external}</th><td>{doc.cleaned_title || '—'}</td><td className="num">{count(doc.total_entities)}</td>
          <td className="num">{count(doc.reviewed_groups)} / {count(doc.prediction_groups)}</td>
        </tr>)}</tbody>
      </table></div>
    </div>)}
    {!visible.length && <p className="analytics-empty">No documents uploaded yet.</p>}
  </section>
}
