import type { ClassCounts, EntityCounts } from '../../../api/types'
import { count } from './format'

export function NormalizationComparison({ totals, classes }: { totals: EntityCounts; classes: ClassCounts[] }) {
  const rows = classes.filter(item => item.total_entities > 0)
  const maximum = rows.reduce((max, row) => Math.max(max, row.unique_entities, row.normalized_unique_entities), 1)
  const change = totals.normalized_unique_entities - totals.unique_entities

  return <section className="analytics-panel analytics-normalization" aria-labelledby="analytics-normalization">
    <h3 id="analytics-normalization">Normalization comparison</h3>
    <p>Counts distinct original and normalized text within each uploaded class. The project total adds the class counts.</p>
    <div className="normalization-examples">
      <div>
        <h4>Case 1 · Text stays the same</h4>
        <dl><dt>entity_text</dt><dd><code>Original_Text</code></dd>
          <dt>normalized_entity_text</dt><dd><code>Original_Text</code></dd></dl>
        <p><strong>1 → 1.</strong> No change in the unique count.</p>
      </div>
      <div>
        <h4>Case 2 · Text changes</h4>
        <dl><dt>entity_text</dt><dd><code>Original_Text</code></dd>
          <dt>normalized_entity_text</dt><dd><code>Some_Normalized_Text</code></dd></dl>
        <p><strong>1 → 1</strong> for this mention alone. If another mention of <code>Original_Text</code> keeps its original name, the count becomes <strong>1 → 2</strong>.</p>
      </div>
    </div>
    <div className="normalization-project">
      <h4>Project total</h4>
      <dl><div><dt>Before</dt><dd>{count(totals.unique_entities)}</dd></div>
        <div><dt>After</dt><dd>{count(totals.normalized_unique_entities)}</dd></div>
        <div><dt>Change</dt><dd>{change === 0 ? 'Same' : `${count(Math.abs(change))} ${change < 0 ? 'fewer' : 'more'}`}</dd></div></dl>
    </div>
    <h4 id="normalization-by-class">Before and after by class</h4>
    {rows.length ? <ul className="normalization-bars" aria-labelledby="normalization-by-class">
      {rows.map(row => <li key={row.label}>
        <strong>{row.label}</strong>
        <dl>{([['Before', row.unique_entities], ['After', row.normalized_unique_entities]] as const).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd className="analytics-bar-cell">
            <span className={'analytics-bar' + (label === 'After' ? ' analytics-bar-unique' : '')} aria-hidden="true">
              <span style={{ width: `${100 * value / maximum}%` }} />
            </span><span>{count(value)}</span>
          </dd></div>)}</dl>
      </li>)}
    </ul> : <p>No entities to compare yet.</p>}
  </section>
}
