import type { ClassCounts, EntityCounts } from '../../../api/types'
import { count } from './format'

function comparisonRow(label: string, values: EntityCounts, className?: string) {
  const before = values.unique_entities
  const after = values.normalized_unique_entities
  const difference = after - before
  const change = difference === 0 ? 'Same' : `${count(Math.abs(difference))} ${difference < 0 ? 'fewer' : 'more'}`

  return <tr key={label} className={className}>
    <th scope="row">{label}</th>
    <td className="num">{count(before)}</td>
    <td className="num">{count(after)}</td>
    <td className="num">{values.total_entities ? change : 'No entities'}</td>
  </tr>
}

export function NormalizationComparison({ totals, classes }: { totals: EntityCounts; classes: ClassCounts[] }) {
  return <section className="analytics-panel" aria-labelledby="analytics-normalization">
    <h3 id="analytics-normalization">Normalization comparison</h3>
    <p>Counts distinct original and normalized text within each uploaded class. The project total adds the class counts.</p>
    <div className="metrics-scroll">
      <table className="metrics-table analytics-table analytics-normalization-table" aria-labelledby="analytics-normalization">
        <thead><tr><th scope="col">Project / Class</th><th scope="col">Before</th>
          <th scope="col">After</th><th scope="col">Change</th></tr></thead>
        <tbody>{comparisonRow('Project total', totals, 'analytics-normalization-total')}</tbody>
        <tbody>{classes.filter(item => item.total_entities > 0).map(item => comparisonRow(item.label, item))}</tbody>
      </table>
    </div>
  </section>
}
