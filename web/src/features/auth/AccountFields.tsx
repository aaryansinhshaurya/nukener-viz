import { useState } from 'react'

export function EmailField({ id, email }: { id: string; email?: string }) {
  return <>
    <label className="field-label" htmlFor={id}>Email</label>
    <input className="field" id={id} name="email" type="email" placeholder="you@example.com"
      autoComplete="username" defaultValue={email} required />
  </>
}

export function PasswordField({ id, isNew }: { id: string; isNew?: boolean }) {
  const [visible, setVisible] = useState(false)
  return <>
    <label className="field-label" htmlFor={id}>Password</label>
    <div className="password-field">
      <input className="field" id={id} name="password" type={visible ? 'text' : 'password'}
        placeholder={isNew ? 'At least 8 characters' : 'Your password'}
        autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 8 : undefined} required />
      <button className="password-toggle" type="button" aria-label={visible ? 'Hide password' : 'Show password'}
        aria-controls={id} aria-pressed={visible} onClick={() => setVisible(value => !value)}>👁</button>
    </div>
  </>
}
