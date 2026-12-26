import type { ClassAnalytics, ConfidenceBin } from '../../../api/types'
import { count, percent } from './format'

const confidenceRange = (bin: ConfidenceBin) => `${percent(bin.lower)}–${percent(bin.upper)}`

export function ReviewResults({ classes }: { classes: ClassAnalytics[] }) {
  const hasEntities = classes.some(item => item.total_entities > 0 || item.fn > 0)
  return <section className="analytics-panel" aria-labelledby="analytics-results">
      <h3 id="analytics-results">Review results by class</h3>
      {hasEntities ? <div className="metrics-scroll"><table className="metrics-table analytics-table" aria-labelledby="analytics-results">
        <thead><tr>{['Class', 'TP', 'FP', 'FN', 'Precision', 'Recall', 'F1'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{classes.map(item => <tr key={item.label}>
          <th scope="row">{item.label}</th><td className="num">{count(item.tp)}</td><td className="num">{count(item.fp)}</td>
          <td className="num">{count(item.fn)}</td><td className="num">{percent(item.precision)}</td>
          <td className="num">{percent(item.recall)}</td><td className="num">{percent(item.f1)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="analytics-empty">No top-level classes to evaluate yet.</p>}
      {hasEntities && <p className="analytics-footnote">Recall and F1 require recorded false negatives.</p>}
  </section>
}

export function ConfidenceQuality({ bins, missing }: { bins: ConfidenceBin[]; missing: number }) {
  const maxMentions = Math.max(0, ...bins.map(bin => bin.tp + bin.fp + bin.unreviewed))
  return <section className="analytics-panel" aria-labelledby="analytics-confidence">
      <h3 id="analytics-confidence">Confidence vs. correctness</h3>
      <p>Scored mentions use the current verdict of their normalized entity. Correctness is the share of reviewed mentions marked TP.</p>
      {maxMentions > 0 ? <div className="analytics-confidence-layout">
        <div className="analytics-histogram" aria-hidden="true">
          {bins.map(bin => <div className="analytics-bin" key={bin.lower}>
            <div className="analytics-stack">
              <span className="analytics-correct" style={{ height: `${100 * bin.tp / maxMentions}%` }} />
              <span className="analytics-incorrect" style={{ height: `${100 * bin.fp / maxMentions}%` }} />
              <span className="analytics-unreviewed" style={{ height: `${100 * bin.unreviewed / maxMentions}%` }} />
            </div>
            <span>{confidenceRange(bin)}</span>
          </div>)}
        </div>
        <div className="metrics-scroll"><table className="metrics-table analytics-table" aria-labelledby="analytics-confidence">
          <thead><tr><th scope="col">Confidence</th><th scope="col"><span className="analytics-swatch analytics-correct" />TP</th>
            <th scope="col"><span className="analytics-swatch analytics-incorrect" />FP</th>
            <th scope="col"><span className="analytics-swatch analytics-unreviewed" />Unreviewed</th><th scope="col">Correctness</th></tr></thead>
          <tbody>{bins.map(bin => <tr key={bin.lower}>
            <th scope="row">{confidenceRange(bin)}</th><td className="num">{count(bin.tp)}</td>
            <td className="num">{count(bin.fp)}</td><td className="num">{count(bin.unreviewed)}</td>
            <td className="num">{percent(bin.tp + bin.fp ? bin.tp / (bin.tp + bin.fp) : null)}</td>
          </tr>)}</tbody>
        </table></div>
      </div> : <p className="analytics-empty">No mentions with confidence scores between 0 and 1.</p>}
      {missing > 0 && <p className="analytics-footnote">{count(missing)} {missing === 1 ? 'mention has' : 'mentions have'} no valid confidence score.</p>}
  </section>
}
