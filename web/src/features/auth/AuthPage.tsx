import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import { ThemeButton } from '../../app/providers'
import type { InviteState } from './AcceptInvite'
import { Login, type LoginAction } from './Login'
import { Signup } from './Signup'

const headings = {
  login: ['Welcome back', 'Sign in to continue your review.'],
  signup: ['Create your account', 'Sign up to start reviewing model predictions.'],
}

export function AuthPage({ invite, onLogin }: {
  invite?: InviteState; onLogin: LoginAction
}) {
  const [tab, setTab] = useState<'login' | 'signup'>(invite ? 'signup' : 'login')
  const [apiStatus, setApiStatus] = useState('')
  const [title, description] = headings[tab]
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
        <div className="landing-shortcuts">
          <button className="btn btn-primary" type="button" onClick={() => setTab('signup')}>Create account</button>
          <button className="btn btn-ghost" type="button" onClick={() => setTab('login')}>Log in</button>
        </div>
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
          <div className="auth-tabs" id="authTabs" aria-label="Account access">
            <button className={tab === 'login' ? 'active' : ''} type="button" data-authtab="login" onClick={() => setTab('login')}>Log in</button>
            <button className={tab === 'signup' ? 'active' : ''} type="button" data-authtab="signup" onClick={() => setTab('signup')}>Create account</button>
          </div>
          {tab === 'login' ? <Login email={preview?.email} onLogin={onLogin} />
            : <Signup email={preview?.email} onLogin={onLogin} />}
        </div>
        <p className="auth-footnote">Your role is set inside each project you join.</p>
      </main>
    </div>
  </section>
}
