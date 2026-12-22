import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api/client'
import { EmailField, PasswordField } from './AccountFields'
import type { LoginAction } from './Login'

export function Signup({ email, onLogin }: { email?: string; onLogin: LoginAction }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('name')).trim()
    const email = String(fields.get('email')).trim()
    const password = String(fields.get('password'))
    if (!name) { setError('Enter your name.'); return }
    setBusy(true)
    setError('')
    try {
      await api('/auth/signup', { auth: false, method: 'POST', body: { name, email, password } })
      await onLogin(email, password)
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <form id="authFormSignup" onSubmit={submit}>
    <label className="field-label" htmlFor="signupName">Name</label>
    <input className="field" id="signupName" name="name" placeholder="Your name" autoComplete="name" maxLength={255} required />
    <EmailField key={email} id="signupEmail" email={email} />
    <PasswordField id="signupPassword" isNew />
    <div className="error-text" role="alert">{error}</div>
    <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>
      Create account <span aria-hidden="true">→</span>
    </button>
  </form>
}
