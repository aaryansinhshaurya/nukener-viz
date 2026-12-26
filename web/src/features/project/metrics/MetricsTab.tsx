import { useEffect, useState } from 'react'
import { api, documentPath, download, errorMessage } from '../../../api/client'
import type { Metrics } from '../../../api/types'

const precision = (value: number | null) => value === null ? '—' : (value * 100).toFixed(1) + '%'

function MetricsSection({ metrics, heading, classHeading }: { metrics: Metrics; heading: string; classHeading: string }) {
  return <>
    <h4 className="metric-heading">{heading}</h4>
    <div className="metric-cards">
      <div className="metric-card">
        <div className="metric-val metric-precision">{precision(metrics.precision)}</div>
        <div className="metric-lbl">Overall precision</div>
      </div>
      <div className="metric-card">
        <div className="metric-val metric-coverage">{metrics.percent_reviewed}%</div>
        <div className="metric-lbl">Review coverage</div>
        <div className="metric-sub">{metrics.reviewed_model_entities} of {metrics.total_model_entities} normalized entities</div>
      </div>
      <div className="metric-card">
        <div className="metric-val">{metrics.reviewed_model_entities.toLocaleString()}</div>
        <div className="metric-lbl">Reviewed entities</div>
      </div>
      <div className="metric-card">
        <div className="metric-val metric-precision">{metrics.tp.toLocaleString()}</div>
        <div className="metric-lbl">True positives</div>
      </div>
      <div className="metric-card">
        <div className="metric-val metric-false-positive">{metrics.fp.toLocaleString()}</div>
        <div className="metric-lbl">False positives</div>
      </div>
    </div>
    <h4 className="metric-heading metric-class-heading">{classHeading}</h4>
    {metrics.class_metrics.length > 0
      ? <div className="metrics-scroll"><table className="metrics-table">
        <thead><tr><th scope="col">Class</th>
          {['True positives', 'False positives', 'Precision', 'Reviewed / Total', 'Coverage'].map(label => <th className="num" key={label} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>{metrics.class_metrics.map(item => <tr key={item.label}>
          <td>{item.label}</td><td className="num">{item.tp}</td><td className="num">{item.fp}</td>
          <td className="num">{precision(item.precision)}</td>
          <td className="num">{item.reviewed_model_entities} / {item.total_model_entities}</td>
          <td className="num">{item.percent_reviewed}%</td>
        </tr>)}</tbody>
      </table></div>
      : <div className="empty-state">No normalized entities</div>}
  </>
}

export function MetricsTab({ project, projectId, doc, revision }: {
  project: string; projectId: string; doc: string | null; revision: number
}) {
  const [result, setResult] = useState<{ all: Metrics; selected: Metrics | null }>()
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    void Promise.all([
      api<Metrics>(project + '/metrics', options),
      doc ? api<Metrics>(documentPath(project, doc) + '/metrics', options) : Promise.resolve(null),
    ]).then(([all, selected]) => {
      if (!controller.signal.aborted) { setResult({ all, selected }); setError('') }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    })
    return () => controller.abort()
  }, [project, doc, revision])

  async function exportAs(format: 'csv' | 'json') {
    setExportError('')
    try { await download(project + '/export?format=' + format, 'ner-reviews-' + projectId + '.' + format) }
    catch (reason) { setExportError(errorMessage(reason)) }
  }

  return <div id="metricsPanel">
    <div className="btn-group metrics-export">
      <button className="btn btn-ghost" type="button" onClick={() => void exportAs('csv')}>Export CSV</button>
      <button className="btn btn-ghost" type="button" onClick={() => void exportAs('json')}>Export JSON</button>
    </div>
    {(error || exportError) && <p className="error-text" role="alert">{error || exportError}</p>}
    {result ? <>
      <MetricsSection metrics={result.all} heading="Project-wide summary" classHeading="Project metrics by class" />
      {result.selected && <div className="metrics-document">
        <MetricsSection metrics={result.selected} heading={'Current document — ' + doc} classHeading="Current document metrics by class" />
      </div>}
    </> : !error && <div className="empty-state" role="status">Loading metrics…</div>}
  </div>
}
