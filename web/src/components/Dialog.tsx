import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'

export function Dialog({ title, children, onClose, busy = false }: {
  title: string
  children: ReactNode
  onClose: () => void
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className="modal glass dashboard-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <h2 id={titleId}>{title}</h2>
    {children}
  </dialog>
}

export function ConfirmDialog({ title, message, onConfirm, onClose, danger = false }: {
  title: string
  message: string
  onConfirm: () => void
  onClose: () => void
  danger?: boolean
}) {
  return <Dialog title={title} onClose={onClose}>
    <p className="modal-desc">{message}</p>
    <div className="dashboard-dialog-actions">
      <Button onClick={onClose} autoFocus>No</Button>
      <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>Yes</Button>
    </div>
  </Dialog>
}
