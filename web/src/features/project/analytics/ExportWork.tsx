import { useState } from 'react'
import { download, errorMessage } from '../../../api/client'
import { Button } from '../../../components/Button'

export function ExportWork({ project, projectId }: { project: string; projectId: string }) {
  const [pending, setPending] = useState<'csv' | 'json' | 'pdf' | null>(null)
  const [error, setError] = useState('')

  async function exportAs(format: 'csv' | 'json' | 'pdf') {
    setPending(format)
    setError('')
    try {
      if (format === 'pdf') await download(project + '/analytics/export')
      else await download(project + '/export?format=' + format, 'ner-reviews-' + projectId + '.' + format)
    }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setPending(null) }
  }

  return <section className="analytics-panel" aria-labelledby="analytics-export">
    <div className="analytics-section-header">
      <h3 id="analytics-export">Export Work</h3>
      <div className="btn-group analytics-export-actions">
        <Button disabled={pending !== null} onClick={() => void exportAs('csv')}>Export CSV</Button>
        <Button disabled={pending !== null} onClick={() => void exportAs('json')}>Export JSON</Button>
        <Button disabled={pending !== null} onClick={() => void exportAs('pdf')}>
          {pending === 'pdf' ? 'Preparing PDF…' : 'Export Analytics (PDF)'}
        </Button>
      </div>
    </div>
    {error && <p className="error-text" role="alert">{error}</p>}
  </section>
}
