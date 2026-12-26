import type { ClassAnalytics } from '../../../api/types'
import { isOrganizationClass } from '../../../lib/ontologyColors'
import { count } from './format'

// Space adjacent slices around the color wheel, even when there are many subtypes.
const subtypeColor = (index: number) => `hsl(${(213 + index * 137.5) % 360} 60% 51%)`

export function EntityBreakdown({ classes }: { classes: ClassAnalytics[] }) {
  const inventory = classes.filter(item => item.total_entities > 0)
    .sort((first, second) => second.total_entities - first.total_entities)
  const max = inventory[0]?.total_entities ?? 1
  const subtypes = inventory.filter(item => isOrganizationClass(item.label))
  const totals = subtypes.reduce((total, item) => ({
    mentions: total.mentions + item.total_entities,
    unique: total.unique + item.unique_entities,
    normalized: total.normalized + item.normalized_unique_entities,
  }), { mentions: 0, unique: 0, normalized: 0 })
  let offset = 0
  const slices = subtypes.map((item, index) => {
    const start = offset
    offset += item.total_entities
    return `${subtypeColor(index)} ${start / totals.mentions}turn ${offset / totals.mentions}turn`
  })

  return <div className="analytics-grid">
    <section className="analytics-panel" aria-labelledby="analytics-classes">
      <h3 id="analytics-classes">Entities by class</h3>
      <p>Unique counts are per class across the project. Normalized counts use the supplied normalized text and ignore case.</p>
      {inventory.length ? <div className="metrics-scroll">
        <table className="metrics-table analytics-table" aria-labelledby="analytics-classes">
          <thead><tr><th scope="col">Class</th><th scope="col">Mentions</th><th scope="col">Unique</th>
            <th scope="col">Normalized unique</th></tr></thead>
          <tbody>{inventory.map(item => <tr key={item.label}>
            <th scope="row">{item.label}</th>
            <td className="num analytics-mention">
              <span className="analytics-bar" aria-hidden="true"><span style={{ width: `${100 * item.total_entities / max}%` }} /></span>
              <span>{count(item.total_entities)}</span>
            </td>
            <td className="num">{count(item.unique_entities)}</td>
            <td className="num">{count(item.normalized_unique_entities)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="analytics-empty">No uploaded entity mentions yet.</p>}
    </section>
    <section className="analytics-panel" aria-labelledby="analytics-orgs">
      <h3 id="analytics-orgs">Organization and company subtypes</h3>
      {subtypes.length ? <>
        <div className="analytics-ring" style={{ background: `conic-gradient(${slices.join(', ')})` }} aria-hidden="true">
          <div><strong>{count(totals.mentions)}</strong><span>mentions</span></div>
        </div>
        <div className="metrics-scroll"><table className="metrics-table analytics-table" aria-labelledby="analytics-orgs">
          <thead><tr><th scope="col">Subtype</th><th scope="col">Mentions</th><th scope="col">Unique</th>
            <th scope="col">Normalized unique</th></tr></thead>
          <tbody>{subtypes.map((item, index) => <tr key={item.label}>
            <th scope="row"><span className="analytics-swatch" aria-hidden="true"
              style={{ background: subtypeColor(index) }} />{item.label}</th>
            <td className="num">{count(item.total_entities)}</td><td className="num">{count(item.unique_entities)}</td>
            <td className="num">{count(item.normalized_unique_entities)}</td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td className="num">{count(totals.mentions)}</td>
            <td className="num">{count(totals.unique)}</td><td className="num">{count(totals.normalized)}</td></tr></tfoot>
        </table></div>
      </> : <p className="analytics-empty">No organization or company classes in this dataset.</p>}
    </section>
  </div>
}
