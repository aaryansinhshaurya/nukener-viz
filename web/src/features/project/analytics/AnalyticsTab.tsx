import { useEffect, useState } from 'react'
import { api, errorMessage } from '../../../api/client'
import type { ProjectAnalytics } from '../../../api/types'
import { EntityBreakdown, OrganizationBreakdown } from './EntityBreakdown'
import { ExportWork } from './ExportWork'
import { NormalizationComparison } from './NormalizationComparison'
import { ConfidenceQuality, ReviewResults } from './ReviewQuality'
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
    void api<ProjectAnalytics>(project + '/analytics', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(result)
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
      {data.top_level_classes && data.organization_subtypes ? <>
        <div className="analytics-grid">
          <EntityBreakdown classes={data.top_level_classes} total={data.totals.total_entities} />
          <ReviewResults classes={data.top_level_classes} />
        </div>
        <OrganizationBreakdown subtypes={data.organization_subtypes} />
      </> : <p role="status">Top-level class breakdowns will be available when the API is updated.</p>}
      <ConfidenceQuality bins={data.confidence} missing={data.missing_confidence} />
      <NormalizationComparison totals={data.totals} classes={data.classes} />
      <SourceDocuments sources={data.sources} />
    </>}
    <ExportWork project={project} projectId={projectId} />
  </div>
}
