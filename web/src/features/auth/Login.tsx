import { useState, type FormEvent } from 'react'
import { errorMessage } from '../../api/client'
import { EmailField, PasswordField } from './AccountFields'

export type LoginAction = (email: string, password: string) => Promise<void>

export function Login({ email, onLogin }: { email?: string; onLogin: LoginAction }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try { await onLogin(String(fields.get('email')).trim(), String(fields.get('password'))) }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <form id="authFormLogin" onSubmit={submit}>
    <EmailField key={email} id="loginEmail" email={email} />
    <PasswordField id="loginPassword" />
    <div className="error-text" role="alert">{error}</div>
    <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>Log in <span aria-hidden="true">→</span></button>
  </form>
}
