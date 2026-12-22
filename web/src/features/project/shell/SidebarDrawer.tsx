import { useState, type ReactNode } from 'react'
import { DocumentList } from '../annotate/DocumentList'
import type { ComponentProps } from 'react'

export function SidebarDrawer({ open, legend, ...list }: ComponentProps<typeof DocumentList> & { open: boolean; legend: ReactNode }) {
  const [docsOpen, setDocsOpen] = useState(true)
  return <aside className="sidebar" id="projectSidebar" inert={!open}>
    <div className={'panel glass-sm collapsible' + (docsOpen ? ' open' : '')}>
      <button className="panel-header panel-button" type="button" aria-expanded={docsOpen} aria-controls="docList"
        onClick={() => setDocsOpen(value => !value)}>
        <span className="chev" aria-hidden="true">›</span><span className="panel-title">Documents</span>
        <span className="badge">{list.documents.length}</span>
      </button>
      <div className="panel-body" inert={!docsOpen}><DocumentList {...list} /></div>
    </div>
    {legend}
  </aside>
}
