import type { ClassCounts } from '../../../api/types'
import { SubtypeDonut } from './SubtypeDonut'
import { count } from './format'

// Space adjacent subtype slices around the color wheel.
const subtypeColor = (index: number) => `hsl(${(213 + index * 137.5) % 360} 60% 51%)`
const countColumns = ['total_entities', 'unique_entities'] as const

function CountComparison({ rows, colors, heading, labelColumn }: {
  rows: ClassCounts[]; colors?: string[]; heading: string; labelColumn: string
}) {
  const max = rows.reduce((largest, row) => Math.max(largest, row.total_entities), 1)
  return <div className="metrics-scroll">
    <table className="metrics-table analytics-table analytics-comparison" aria-labelledby={heading}>
      <colgroup><col className="analytics-label-column" /><col /><col /></colgroup>
      <thead><tr><th scope="col">{labelColumn}</th><th scope="col">Total mentions</th><th scope="col">Unique entities</th></tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.label}>
        <th scope="row">{colors && <span className="analytics-swatch" aria-hidden="true" style={{ background: colors[index] }} />}{row.label}</th>
        {countColumns.map(column => <td className="num" key={column}>
          <span className="analytics-bar-cell">
            <span className={'analytics-bar ' + (column === 'unique_entities' ? 'analytics-bar-unique' : '')} aria-hidden="true">
              <span style={{ width: `${100 * row[column] / max}%` }} />
            </span>
            <span>{count(row[column])}</span>
          </span>
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export function EntityBreakdown({ classes, total }: { classes: ClassCounts[]; total: number }) {
  const charted = classes.reduce((sum, item) => sum + item.total_entities, 0)
  const outsideOntology = total - charted
  return <section className="analytics-panel" aria-labelledby="analytics-classes">
    <h3 id="analytics-classes">Entities by class</h3>
    {charted > 0 ? <CountComparison rows={classes} heading="analytics-classes" labelColumn="Class" />
      : <p className="analytics-empty">No mentions in the six top-level classes yet.</p>}
    {outsideOntology > 0 && <p className="analytics-footnote">{count(outsideOntology)} {outsideOntology === 1 ? 'mention uses a label' : 'mentions use labels'} outside the six top-level classes.</p>}
  </section>
}

export function OrganizationBreakdown({ subtypes }: { subtypes: ClassCounts[] }) {
  const colors = subtypes.map((_, index) => subtypeColor(index))
  return <section className="analytics-panel" aria-labelledby="analytics-orgs">
    <h3 id="analytics-orgs">Organization and company subtypes</h3>
    {subtypes.length ? <div className="analytics-organization">
      <CountComparison rows={subtypes} colors={colors} heading="analytics-orgs" labelColumn="Subtype" />
      <div className="analytics-pies">
        <SubtypeDonut title="Total mentions" rows={subtypes} colors={colors} metric="total_entities" />
        <SubtypeDonut title="Unique entities" rows={subtypes} colors={colors} metric="unique_entities" />
      </div>
    </div> : <p className="analytics-empty">No organization or company classes in this dataset.</p>}
  </section>
}
