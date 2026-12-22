import { useRef, useState } from 'react'
import type { Invitation } from '../../../api/types'

export function ShareLink({ invitation, url }: { invitation: Invitation; url: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Copied')
    } catch {
      input.current?.focus()
      input.current?.select()
      setStatus('Select and copy the link above.')
    }
  }

  return <div className="share-link-panel">
    <input ref={input} className="field" value={url} readOnly aria-label={'Share link for ' + invitation.email} />
    <button className="btn btn-primary" type="button" onClick={() => void copy()}>Copy link</button>
    <span role="status">{status}</span>
    <span className="share-link-note">Send this link to {invitation.email}. It works once and expires {new Date(invitation.expires_at).toLocaleDateString()}.
      {' '}Generating another link invalidates this one.</span>
  </div>
}
