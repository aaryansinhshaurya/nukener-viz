import { useState } from 'react'
import { ontologyColor } from '../../../lib/ontologyColors'

export function EntityLegend({ labels, hidden, onChange }: {
  labels: ReadonlyMap<string, number>
  hidden: ReadonlySet<string>
  onChange: (next: Set<string>) => void
}) {
  const [open, setOpen] = useState(true)
  const entries = [...labels].sort((a, b) => b[1] - a[1])
  const visibleCount = entries.filter(([label]) => !hidden.has(label)).length
  return <div className={'panel glass-sm collapsible' + (open ? ' open' : '')} id="legendCard">
    <div className="panel-header legend-header">
      <button className="legend-toggle" type="button" aria-expanded={open} aria-controls="legendItems" onClick={() => setOpen(value => !value)}>
        <span className="chev" aria-hidden="true">›</span><span>Entity Types</span>
      </button>
      <div className="btn-group" role="group" aria-label="Entity type visibility">
        <button className="toolbar-btn" type="button" aria-pressed={visibleCount > 0 && visibleCount === labels.size}
          onClick={() => onChange(new Set())}>All</button>
        <button className="toolbar-btn" type="button" aria-pressed={visibleCount === 0}
          onClick={() => onChange(new Set(labels.keys()))}>None</button>
      </div>
    </div>
    <div className="panel-body">
      <div className="legend-list" id="legendItems">
        {entries.map(([label, count]) => <button key={label} type="button"
          className={'legend-tag' + (hidden.has(label) ? ' inactive' : '')} data-type={label}
          aria-pressed={!hidden.has(label)} data-color={ontologyColor(label)} title={label} onClick={() => {
            const next = new Set(hidden)
            if (next.has(label)) next.delete(label)
            else next.add(label)
            onChange(next)
          }}>
          <span className="legend-dot" /><span className="legend-label">{label}</span><span className="legend-count">{count}</span>
        </button>)}
      </div>
    </div>
  </div>
}
