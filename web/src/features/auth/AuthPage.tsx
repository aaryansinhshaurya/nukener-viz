import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import { ThemeButton } from '../../app/providers'
import type { InviteState } from './AcceptInvite'
import { Login, type LoginAction } from './Login'
import { Signup } from './Signup'
import { ForgotPassword, ResetPassword } from './ResetPassword'

const headings = {
  login: ['Welcome back', 'Sign in to continue your review.'],
  signup: ['Create your account', 'Sign up to start reviewing model predictions.'],
  forgot: ['Reset your password', 'We’ll email you a link to choose a new one.'],
  reset: ['Choose a new password', 'Enter a new password for your account.'],
}

export function AuthPage({ invite, reset, onReset, onLogin }: {
  invite?: InviteState; reset: string | null; onReset: () => void; onLogin: LoginAction
}) {
  const [tab, setTab] = useState<'login' | 'signup' | 'forgot'>(invite ? 'signup' : 'login')
  const [apiStatus, setApiStatus] = useState('')
  const [notice, setNotice] = useState('')
  const [title, description] = headings[reset ? 'reset' : tab]
  const preview = invite?.preview

  useEffect(() => {
    const controller = new AbortController()
    void api('/health', { auth: false, signal: controller.signal }).catch(() => {
      if (!controller.signal.aborted) setApiStatus('The service is unavailable right now. Please try again shortly.')
    })
    return () => controller.abort()
  }, [])

  return <section className="landing" id="landingPage">
    <div className="landing-layout">
      <header className="landing-nav">
        <a className="landing-brand" href="/" aria-label="NFKD NER Review home">
          <span className="landing-brand-mark" aria-hidden="true">N</span>
          <span>NFKD NER <span className="brand-muted">Review</span></span>
        </a>
        <ThemeButton />
      </header>
      <div className="landing-hero">
        <div className="eyebrow">Nuclear Fusion</div>
        <h1>NER Review Platform</h1>
        <p>A secure workspace for NER review, review-based analysis, and export-ready annotated data.</p>
        {!reset && <div className="landing-shortcuts">
          <button className="btn btn-primary" type="button" onClick={() => setTab('signup')}>Create account</button>
          <button className="btn btn-ghost" type="button" onClick={() => setTab('login')}>Log in</button>
        </div>}
        <div className="landing-features"><span>NER</span><span>Role Based Review</span><span>Analysis</span></div>
      </div>
      <main className="auth-section">
        <div className="auth-card">
          <div className="auth-heading"><div className="eyebrow brand-eyebrow">NFKD NER Review</div><h2>{title}</h2><p>{description}</p></div>
          {invite && <div className="invite-preview" role="status">
            {preview ? <><strong>Invitation to {preview.project_name}</strong>
              <p>{preview.role} access for {preview.email}. Sign in or create an account with that email to review the invitation.</p></>
              : invite.error || 'Loading invitation…'}
          </div>}
          <div className="auth-api-status" role="status">{apiStatus}</div>
          {notice && <div className="status-line" role="status">{notice}</div>}
          {!reset && tab !== 'forgot' && <div className="auth-tabs" id="authTabs" aria-label="Account access">
            <button className={tab === 'login' ? 'active' : ''} type="button" data-authtab="login" onClick={() => setTab('login')}>Log in</button>
            <button className={tab === 'signup' ? 'active' : ''} type="button" data-authtab="signup" onClick={() => setTab('signup')}>Create account</button>
          </div>}
          {reset ? <ResetPassword token={reset} onReset={message => { setNotice(message); setTab('login'); onReset() }} />
            : tab === 'login' ? <Login email={preview?.email} onLogin={onLogin} onForgot={() => setTab('forgot')} />
            : tab === 'signup' ? <Signup email={preview?.email} onLogin={onLogin} />
            : <ForgotPassword onBack={() => setTab('login')} />}
        </div>
        <p className="auth-footnote">Your role is set inside each project you join.</p>
      </main>
    </div>
  </section>
}
