import { useEffect, useState } from 'react'
import { api, documentPath, errorMessage } from '../../../api/client'
import type { Metrics } from '../../../api/types'

const precision = (value: number | null) => value === null ? '—' : (value * 100).toFixed(1) + '%'

function DocumentMetrics({ metrics, doc }: { metrics: Metrics; doc: string }) {
  return <>
    <h4 className="metric-heading">Current document — {doc}</h4>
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
    <h4 id="document-metrics-by-class" className="metric-heading metric-class-heading">Current document metrics by class</h4>
    {metrics.class_metrics.length > 0
      ? <div className="metrics-scroll"><table className="metrics-table" aria-labelledby="document-metrics-by-class">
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

export function MetricsTab({ project, doc, revision }: {
  project: string; doc: string | null; revision: number
}) {
  const path = doc === null ? null : documentPath(project, doc) + '/metrics'
  const [result, setResult] = useState<{ path: string; metrics?: Metrics; error?: string }>()
  const current = result?.path === path ? result : undefined

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    void api<Metrics>(path, { signal: controller.signal }).then(metrics => {
      if (!controller.signal.aborted) setResult({ path, metrics })
    }).catch(reason => {
      if (!controller.signal.aborted) setResult({ path, error: errorMessage(reason) })
    })
    return () => controller.abort()
  }, [path, revision])

  return <div id="metricsPanel">
    {doc === null ? <div className="empty-state">Select a document to see its metrics.</div>
      : current?.error ? <p className="error-text" role="alert">{current.error}</p>
      : current?.metrics ? <DocumentMetrics metrics={current.metrics} doc={doc} />
      : <div className="empty-state" role="status">Loading metrics…</div>}
  </div>
}
