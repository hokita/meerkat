import type { MouseEvent } from 'react'
import type { ProjectCard, Stage } from '../shared/projects'
import type { Access } from './access'
import { Banners } from './Banners'
import { DeploysTab } from './Deploys'
import { useNow } from './elapsed'
import { Inbox } from './Inbox'
import { ProjectsBoard } from './ProjectsBoard'
import { useSelection } from './selection'
import { TimelineTab } from './Timeline'
import { needsSummary, shownBoard } from './SessionList'
import { useMeerkatStream } from './useMeerkatStream'
import { useProjects } from './useProjects'
import { browserTicketEnv, moveCard } from './ticketsApi'
import { useView, withView, type View } from './view'

interface Tab {
  view: View
  label: string
}

const FULL_TABS: Tab[] = [
  { view: 'projects', label: 'Projects' },
  { view: 'sessions', label: 'Sessions' },
  { view: 'timeline', label: 'Timeline' },
  { view: 'deploys', label: 'Deploys' },
]

const READ_ONLY_TABS: Tab[] = FULL_TABS.filter((tab) => tab.view !== 'sessions')

function Tabs({
  tabs,
  current,
  onOpen,
}: {
  tabs: readonly Tab[]
  current: View
  onOpen: (event: MouseEvent, next: View) => void
}) {
  return (
    <nav className="tabs" aria-label="Views">
      {tabs.map((tab) => (
        <a
          key={tab.view}
          href={withView('', tab.view) || '/'}
          aria-current={tab.view === current ? 'page' : undefined}
          onClick={(event) => onOpen(event, tab.view)}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  )
}

function moveFromPage(card: ProjectCard, stage: Stage): Promise<string | null> {
  return moveCard(card, stage, browserTicketEnv())
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function FullApp() {
  const { board, herdr, stream } = useMeerkatStream()
  const projects = useProjects()
  const now = useNow()
  const { view, show } = useView()
  const { selected, select, preselect, clear, forget } = useSelection()
  const stale = herdr === 'disconnected' || stream === 'lost'
  const shown = shownBoard(board, herdr)
  const summary = shown === null ? null : needsSummary(shown)

  function openTab(event: MouseEvent, next: View): void {
    event.preventDefault()
    if (next === 'projects') forget()
    show(next)
  }

  function openSession(address: string): void {
    show('sessions', address)
    preselect(address)
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Meerkat</h1>
        <Tabs tabs={FULL_TABS} current={view} onOpen={openTab} />
        {view === 'sessions' && summary !== null && <p className="app-summary">{summary}</p>}
      </header>
      <Banners herdr={herdr} stream={view === 'sessions' ? stream : 'open'} />
      {view === 'projects' && (
        <ProjectsBoard
          projects={projects}
          onOpenSession={openSession}
          onMove={moveFromPage}
          clock={clock}
        />
      )}
      {view === 'timeline' && <TimelineTab clock={clock} />}
      {view === 'deploys' && <DeploysTab clock={clock} />}
      {view === 'sessions' && (
        <Inbox
          board={shown}
          now={now}
          stale={stale}
          herdrConnected={herdr === 'connected' && stream !== 'lost'}
          selected={selected}
          onSelect={select}
          onAutoSelect={preselect}
          onBack={clear}
        />
      )}
    </div>
  )
}

function ReadOnlyApp() {
  const projects = useProjects()
  const { view, show } = useView()
  const herdr = projects.state === 'loading' ? null : (projects.view?.herdr ?? null)
  const current = view === 'sessions' ? 'projects' : view

  function openTab(event: MouseEvent, next: View): void {
    event.preventDefault()
    show(next)
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Meerkat</h1>
        <Tabs tabs={READ_ONLY_TABS} current={current} onOpen={openTab} />
      </header>
      <Banners herdr={herdr} stream="open" />
      {current === 'projects' && <ProjectsBoard projects={projects} clock={clock} />}
      {current === 'timeline' && <TimelineTab clock={clock} />}
      {current === 'deploys' && <DeploysTab clock={clock} />}
    </div>
  )
}

export function App({ access }: { access: Access }) {
  return access === 'read-only' ? <ReadOnlyApp /> : <FullApp />
}
