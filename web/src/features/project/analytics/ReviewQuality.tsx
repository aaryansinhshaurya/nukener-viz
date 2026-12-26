import type { ConfidenceBin } from '../../../api/types'
import { count, percent } from './format'

const confidenceRange = (bin: ConfidenceBin) => `${percent(bin.lower)}–${percent(bin.upper)}`

export function ConfidenceQuality({ bins, missing, belowRange = 0 }: { bins: ConfidenceBin[]; missing: number; belowRange?: number }) {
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
      </div> : <p className="analytics-empty">No mentions in the displayed confidence bands.</p>}
      {missing > 0 && <p className="analytics-footnote">{count(missing)} {missing === 1 ? 'mention has' : 'mentions have'} no valid confidence score.</p>}
      {belowRange > 0 && <p className="analytics-footnote">{count(belowRange)} {belowRange === 1 ? 'mention has' : 'mentions have'} confidence below 1%.</p>}
  </section>
}
