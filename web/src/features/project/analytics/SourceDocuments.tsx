import { useState } from 'react'
import type { AnalyticsSource } from '../../../api/types'
import { count } from './format'

const sourceKey = (source: AnalyticsSource) => JSON.stringify(source.source)
const documentCount = (total: number) => `${count(total)} ${total === 1 ? 'document' : 'documents'}`

export function SourceDocuments({ sources }: { sources: AnalyticsSource[] }) {
  const [selected, setSelected] = useState('all')
  const selection = sources.find(source => sourceKey(source) === selected)
  const visible = selection ? [selection] : sources
  const total = sources.reduce((sum, source) => sum + source.documents.length, 0)

  return <section className="analytics-panel" aria-labelledby="analytics-sources">
    <div className="analytics-section-header">
      <div className="analytics-source-heading">
        <h3 id="analytics-sources">Documents by source</h3>
        <span className="analytics-document-count">{selection
          ? `${count(selection.documents.length)} of ${documentCount(total)}` : documentCount(total)}</span>
      </div>
      {sources.length > 1 && <label>
        <span>Source</span>
        <select className="field" value={selection ? selected : 'all'} onChange={event => setSelected(event.target.value)}>
          <option value="all">All sources</option>
          {sources.map(source => <option key={sourceKey(source)} value={sourceKey(source)}>{source.source ?? 'Unspecified'}</option>)}
        </select>
      </label>}
    </div>
    {visible.length ? <div className="metrics-scroll"><table className="metrics-table analytics-table analytics-documents" aria-labelledby="analytics-sources">
      <colgroup><col className="analytics-doc-id" /><col /><col className="analytics-doc-mentions" /><col className="analytics-doc-reviewed" /></colgroup>
      <thead><tr><th scope="col">Document ID</th><th scope="col">Title</th><th scope="col">Mentions</th>
        <th scope="col">Reviewed / normalized</th></tr></thead>
      {visible.map(source => <tbody key={sourceKey(source)}>
        <tr><th scope="rowgroup" colSpan={4}>
          <span className="analytics-source-heading">{source.source ?? 'Unspecified'}
            <span className="analytics-document-count">{documentCount(source.documents.length)}</span></span>
        </th></tr>
        {source.documents.map(doc => <tr key={doc.doc_id_external}>
          <th scope="row">{doc.doc_id_external}</th><td>{doc.cleaned_title || '—'}</td>
          <td className="num">{count(doc.total_entities)}</td>
          <td className="num">{count(doc.reviewed_groups)} / {count(doc.prediction_groups)}</td>
        </tr>)}
      </tbody>)}
    </table></div> : <p className="analytics-empty">No documents uploaded yet.</p>}
  </section>
}
