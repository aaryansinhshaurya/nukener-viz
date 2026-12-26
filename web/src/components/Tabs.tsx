export const projectTabs = {
  annotate: 'Annotate', metrics: 'Metrics', analytics: 'Analytics', team: 'Team', versions: 'Versions',
}
export type ProjectTab = keyof typeof projectTabs

export function Tabs({ active, onSelect }: { active: ProjectTab; onSelect: (tab: ProjectTab) => void }) {
  return <div className="tabs" role="group" aria-label="Project view">
    {(Object.keys(projectTabs) as ProjectTab[]).map(tab =>
      <button key={tab} className={'tab' + (tab === active ? ' active' : '')} type="button" data-tab={tab}
        aria-pressed={tab === active} onClick={() => onSelect(tab)}>{projectTabs[tab]}</button>,
    )}
  </div>
}
