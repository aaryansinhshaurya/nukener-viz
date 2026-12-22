import type { Project } from '../../api/types'

export function TrashList({ projects, busy, restore }: {
  projects: Project[]; busy: string | null; restore: (id: string) => void
}) {
  return <div className="dashboard-trash" id="dashboardTrash">
    {projects.length === 0 && <div className="empty-state">No deleted projects.</div>}
    {projects.map(project => <div className="trash-row" key={project.id}>
      <span>{project.name} <small>· recoverable for 30 days</small></span>
      <button className="btn btn-ghost" type="button" disabled={busy !== null} onClick={() => restore(project.id)}>Restore</button>
    </div>)}
  </div>
}
