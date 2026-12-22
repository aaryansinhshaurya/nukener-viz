import { ThemeButton } from '../../../app/providers'
import type { User } from '../../../api/types'
import { Button } from '../../../components/Button'
import { Chip } from '../../../components/Chip'

export function TopBar({ name, user, counts, open, connected, busy, onSidebar, onSave, onDashboard, onLogout }: {
  name: string
  user: User
  counts: { documents: number; entities: number; types: number }
  open: boolean
  connected: boolean
  busy: boolean
  onSidebar: () => void
  onSave?: () => void
  onDashboard: () => void
  onLogout: () => void
}) {
  return <header className="topbar glass">
    <div className="topbar-brand">
      <button className="sidebar-toggle" id="sidebarToggle" type="button" aria-label="Show or hide sidebar" aria-expanded={open}
        aria-controls="projectSidebar" title="Show / hide sidebar" onClick={onSidebar}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" />
        </svg>
      </button>
      <span className="brand-icon">🏷️</span>
      <div><div className="brand-name">NFKD NER Review</div><div className="brand-sub" id="projectSubtitle">{name}</div></div>
    </div>
    <div className="topbar-right">
      <div className="stat-row"><Chip>{counts.documents} docs</Chip>
        <Chip>{counts.entities} entities</Chip><Chip>{counts.types} types</Chip></div>
      <span className={'conn-dot ' + (connected ? 'on' : 'off')} title={connected ? 'Realtime connected' : 'Realtime disconnected'}
        aria-label={connected ? 'Realtime connected' : 'Realtime disconnected'} />
      {onSave && <Button disabled={busy} onClick={onSave}>💾 Save version</Button>}
      <div className="user-pill"><div className="avatar">{user.name[0]?.toUpperCase()}</div><span>{user.name}</span></div>
      <Button disabled={busy} onClick={onDashboard}>Dashboard</Button>
      <ThemeButton />
      <Button disabled={busy} onClick={onLogout}>Log out</Button>
    </div>
  </header>
}
