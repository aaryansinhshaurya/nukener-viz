import { useEffect, useRef, useState } from 'react'
import { api, errorMessage, projectPath } from '../../api/client'
import type { ProjectSummary, UploadSummary } from '../../api/types'

export function UploadDataset({ project, disabled, onBusy, onUploaded }: {
  project: ProjectSummary
  disabled: boolean
  onBusy: (value: boolean) => void
  onUploaded: (summary: UploadSummary) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const operation = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => () => operation.current?.abort(), [])

  async function upload(file: File) {
    if (project.has_dataset && !window.confirm(
      'Use “' + file.name + '” as the dataset for “' + project.name +
      '”?\n\nThe previous dataset and reviews will be saved under Versions.',
    )) return
    setBusy(true)
    onBusy(true)
    setStatus('Uploading ' + file.name + '…')
    const controller = new AbortController()
    operation.current = controller
    const body = new FormData()
    body.append('file', file)
    try {
      const summary = await api<UploadSummary>(projectPath(project.id) + '/upload' + (project.has_dataset ? '?replace=true' : ''), {
        method: 'POST', body, signal: controller.signal,
      })
      if (!controller.signal.aborted) onUploaded(summary)
    } catch (error) {
      if (!controller.signal.aborted) setStatus(errorMessage(error))
    } finally {
      if (!controller.signal.aborted) { setBusy(false); onBusy(false) }
      operation.current = null
    }
  }

  return <>
    <input ref={input} type="file" accept=".csv,.json,.jsonl" hidden aria-label="Upload project dataset"
      onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file && !busy) void upload(file)
      }} />
    <button className={'btn ' + (project.has_dataset ? 'btn-ghost' : 'btn-primary')} type="button"
      data-project-action="upload" data-project-id={project.id}
      aria-label={(project.has_dataset ? 'Change dataset for ' : 'Upload dataset to ') + project.name}
      disabled={disabled || busy} onClick={() => input.current?.click()}>
      {project.has_dataset ? 'Change Dataset' : 'Upload Dataset'}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 15V3m0 0L7 8m5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
    </button>
    <div className="dashboard-card-status" role="status" aria-live="polite">{status}</div>
  </>
}
