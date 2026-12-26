import { useEffect, useState } from 'react'
import { api, errorMessage } from '../../../api/client'
import type { Metrics, ProjectAnalytics } from '../../../api/types'
import { ReviewMetrics } from '../metrics/ReviewMetrics'
import { EntityBreakdown, OrganizationBreakdown } from './EntityBreakdown'
import { ExportWork } from './ExportWork'
import { NormalizationComparison } from './NormalizationComparison'
import { ConfidenceQuality } from './ReviewQuality'
import { SourceDocuments } from './SourceDocuments'
import { count } from './format'
import './analytics.css'

export function AnalyticsTab({ project, projectId, revision }: { project: string; projectId: string; revision: number }) {
  const [data, setData] = useState<ProjectAnalytics>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    const options = { signal: controller.signal }
    void api<ProjectAnalytics>(project + '/analytics', options).then(async result => {
      if (controller.signal.aborted) return
      setData(result)
      if (!result.review_metrics) {
        const reviewMetrics = await api<Metrics>(project + '/metrics', options)
        if (!controller.signal.aborted) setData({ ...result, review_metrics: reviewMetrics })
      }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    })
    return () => controller.abort()
  }, [project, revision, retry])

  const stats = data && [
    ['Documents', data.sources.reduce((total, source) => total + source.documents.length, 0)],
    ['Entity mentions', data.totals.total_entities],
    ['Unique entities', data.totals.unique_entities],
    ['Unique normalized entities', data.totals.normalized_unique_entities],
  ] as const

  return <div className="analytics">
    <h2>Project analytics</h2>
    {error && <div className="analytics-error">
      <p className="error-text" role="alert">{error}</p>
      <button type="button" className="btn btn-ghost" onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {!data && !error && <div className="empty-state" role="status">Loading analytics…</div>}
    {data && stats && <>
      <dl className="analytics-kpis">
        {stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{count(value)}</dd></div>)}
      </dl>
      {data.review_metrics ? <section className="analytics-review-summary" aria-labelledby="project-review-summary">
        <h3 id="project-review-summary">Project-wide summary</h3>
        <ReviewMetrics metrics={data.review_metrics} classHeading="Project metrics by class" />
      </section> : !error && <p role="status">Loading project review metrics…</p>}
      {data.top_level_classes && data.organization_subtypes ? <>
        <EntityBreakdown classes={data.top_level_classes} total={data.totals.total_entities} />
        <OrganizationBreakdown subtypes={data.organization_subtypes} />
      </> : <p role="status">Top-level class breakdowns will be available when the API is updated.</p>}
      <ConfidenceQuality bins={data.confidence} missing={data.missing_confidence} belowRange={data.below_range_confidence} />
      <NormalizationComparison totals={data.totals} classes={data.classes} />
      <SourceDocuments sources={data.sources} />
    </>}
    <ExportWork project={project} projectId={projectId} />
  </div>
}
