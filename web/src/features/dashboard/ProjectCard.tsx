import { useState } from 'react'
import type { ProjectSummary } from '../../api/types'
import { UploadDataset } from './UploadDataset'

export function ProjectCard({ project, busy, open, archived, star, remove }: {
  project: ProjectSummary
  busy: boolean
  open: (notice?: string) => void
  archived: () => void
  star: () => void
  remove: () => void
}) {
  const modified = project.updated_at || project.created_at
  const [uploading, setUploading] = useState(false)
  const disabled = busy || uploading
  return <article className="dashboard-card">
    <div className="dashboard-card-heading">
      <span className="project-role">{project.role || 'member'}</span>
      {!project.archived_at && <button type="button" className="project-star" disabled={disabled}
        aria-label={'Star ' + project.name} aria-pressed={project.starred}
        title={project.starred ? 'Unstar project' : 'Star project'} onClick={star}>
        {project.starred ? '★' : '☆'}
      </button>}
    </div>
    <h3><button className="dashboard-card-open" type="button" disabled={disabled} onClick={() => open()}>{project.name}</button></h3>
    <div className="dashboard-card-meta">
      <p>Modified <time dateTime={modified} title={new Date(modified).toLocaleString()}>{modified.slice(0, 10)}</time></p>
      {project.role === 'owner' && <button className="toolbar-btn" type="button" disabled={disabled} onClick={archived}>
        {project.archived_at ? 'Unarchive' : 'Archive'}
      </button>}
    </div>
    {project.role === 'owner' && <div className="dashboard-card-actions">
      <UploadDataset project={project} disabled={busy} onBusy={setUploading} onUploaded={summary => {
        const lines: string[] = []
        if (summary.backup_version_id) lines.push('The previous dataset and reviews were saved in Versions as “Before dataset change”.')
        if (summary.entities_without_offsets === 1) lines.push('One entity appears below its chunk without an inline highlight.')
        if (summary.entities_without_offsets > 1) lines.push(summary.entities_without_offsets + ' entities appear below their chunks without inline highlights.')
        if (summary.entities_skipped === 1) lines.push('One prediction was skipped.')
        if (summary.entities_skipped > 1) lines.push(summary.entities_skipped + ' predictions were skipped.')
        open(lines.join(' '))
      }} />
      <button className="btn btn-danger" type="button" disabled={disabled} aria-label={'Delete ' + project.name} onClick={remove}>
        Delete Project
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" />
        </svg>
      </button>
    </div>}
  </article>
}
