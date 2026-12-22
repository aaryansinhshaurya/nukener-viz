import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api/client'
import { EmailField, PasswordField } from './AccountFields'

export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    setBusy(true)
    setStatus('')
    try {
      const result = await api<{ message: string }>('/auth/forgot-password', {
        auth: false, method: 'POST', body: { email },
      })
      setStatus(result.message)
      setSent(true)
    } catch (error) { setStatus(errorMessage(error)) }
    finally { setBusy(false) }
  }

  return <form onSubmit={submit}>
    <EmailField id="forgotEmail" onInput={() => { setSent(false); setStatus('') }} />
    <div className="status-line" role="status">{status}</div>
    <button className="btn btn-primary auth-submit" id="forgotSubmit" type="submit" disabled={busy || sent}>
      {busy ? 'Sending…' : sent ? 'Password Reset Link Sent' : 'Send reset link →'}
    </button>
    <button className="link-btn auth-back" type="button" onClick={onBack}>Back to login</button>
  </form>
}

export function ResetPassword({ token, onReset }: { token: string; onReset: (message: string) => void }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    setBusy(true)
    try {
      const result = await api<{ message: string }>('/auth/reset-password', {
        auth: false, method: 'POST', body: { token, password },
      })
      onReset(result.message)
    } catch (error) { setStatus(errorMessage(error)) }
    finally { setBusy(false) }
  }

  return <form onSubmit={submit}>
    <PasswordField id="resetPassword" isNew label="New password" />
    <div className="status-line" role="status">{status}</div>
    <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>Change password →</button>
  </form>
}
