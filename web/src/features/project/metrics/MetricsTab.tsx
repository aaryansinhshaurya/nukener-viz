import { useEffect, useState } from 'react'
import { api, documentPath, errorMessage } from '../../../api/client'
import type { Metrics } from '../../../api/types'
import { ReviewMetrics } from './ReviewMetrics'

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
      : current?.metrics ? <>
        <h4 className="metric-heading">Current document — {doc}</h4>
        <ReviewMetrics metrics={current.metrics} classHeading="Current document metrics by class" />
      </>
      : <div className="empty-state" role="status">Loading metrics…</div>}
  </div>
}
