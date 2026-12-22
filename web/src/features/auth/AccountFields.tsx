import { useState } from 'react'

export function EmailField({ id, email, onInput }: { id: string; email?: string; onInput?: () => void }) {
  return <>
    <label className="field-label" htmlFor={id}>Email</label>
    <input className="field" id={id} name="email" type="email" placeholder="you@example.com"
      autoComplete="username" defaultValue={email} onInput={onInput} required />
  </>
}

export function PasswordField({ id, isNew, label = 'Password', onForgot }: {
  id: string; isNew?: boolean; label?: string; onForgot?: () => void
}) {
  const [visible, setVisible] = useState(false)
  return <>
    <div className="auth-password-label">
      <label className="field-label" htmlFor={id}>{label}</label>
      {onForgot && <button className="link-btn" type="button" onClick={onForgot}>Forgot password?</button>}
    </div>
    <div className="password-field">
      <input className="field" id={id} name="password" type={visible ? 'text' : 'password'}
        placeholder={isNew ? 'At least 8 characters' : 'Your password'}
        autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 8 : undefined} required />
      <button className="password-toggle" type="button" aria-label={visible ? 'Hide password' : 'Show password'}
        aria-controls={id} aria-pressed={visible} onClick={() => setVisible(value => !value)}>👁</button>
    </div>
  </>
}
