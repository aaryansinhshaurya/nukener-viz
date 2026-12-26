import { useState } from 'react'
import type { ClassCounts } from '../../../api/types'
import { count } from './format'

// Coordinates are in the chart's 100 × 100 view box.
const center = 50
const radius = 40
const point = (turn: number) => {
  const angle = (turn - 0.25) * 2 * Math.PI
  return `${center + radius * Math.cos(angle)} ${center + radius * Math.sin(angle)}`
}

export function SubtypeDonut({ title, rows, colors, metric }: {
  title: string; rows: ClassCounts[]; colors: string[]; metric: 'total_entities' | 'unique_entities'
}) {
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const total = rows.reduce((sum, row) => sum + row[metric], 0)
  const active = rows.find(row => row.label === (hovered ?? focused))
  let cumulative = 0

  return <figure className="analytics-donut">
    <figcaption>{title}</figcaption>
    <div className="analytics-donut-plot">
      <svg role="group" aria-label={`${title} by subtype`} viewBox="0 0 100 100">
        {rows.map((row, index) => {
          const value = row[metric]
          if (!value) return null
          const start = cumulative / total
          cumulative += value
          const end = cumulative / total
          const slice = {
            fill: 'none', stroke: colors[index], strokeWidth: 15, tabIndex: 0, role: 'img',
            'aria-label': `${row.label}, ${count(value)}`,
            'data-active': active?.label === row.label,
            onPointerEnter: () => setHovered(row.label), onPointerLeave: () => setHovered(null),
            onFocus: () => setFocused(row.label), onBlur: () => setFocused(null),
          }
          return value === total
            ? <circle key={row.label} cx={center} cy={center} r={radius} {...slice} />
            : <path key={row.label} d={`M ${point(start)} A ${radius} ${radius} 0 ${end - start > 0.5 ? 1 : 0} 1 ${point(end)}`} {...slice} />
        })}
        <text x={center} y={center} textAnchor="middle" dominantBaseline="central" aria-hidden="true">{count(total)}</text>
      </svg>
      {active && <div className="analytics-donut-tooltip" role="tooltip"><strong>{active.label}</strong>{' '}<span>{count(active[metric])}</span></div>}
    </div>
  </figure>
}
