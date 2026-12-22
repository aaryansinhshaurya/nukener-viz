export function ProgressBar({ reviewed, total }: { reviewed: number; total: number }) {
  return <div className="progress-wrap">
    <div className="progress-track" aria-hidden="true">
      <div className="progress-fill" style={{ width: (total ? 100 * reviewed / total : 0) + '%' }} />
    </div>
    <span className="progress-chip">{reviewed}/{total} reviewed</span>
  </div>
}
