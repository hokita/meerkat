import type { MouseEvent } from 'react'
import { Banners } from './Banners'
import { useNow } from './elapsed'
import { Inbox } from './Inbox'
import { ProjectsBoard } from './ProjectsBoard'
import { useSelection } from './selection'
import { needsSummary, shownBoard } from './SessionList'
import { useMeerkatStream } from './useMeerkatStream'
import { useProjects } from './useProjects'
import { useView, withView, type View } from './view'

const TABS: { view: View; label: string }[] = [
  { view: 'projects', label: 'Projects' },
  { view: 'sessions', label: 'Sessions' },
]

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function App() {
  const { board, herdr, stream } = useMeerkatStream()
  const projects = useProjects()
  const now = useNow()
  const { view, show } = useView()
  const { selected, select, preselect, clear } = useSelection()
  const stale = herdr === 'disconnected' || stream === 'lost'
  const shown = shownBoard(board, herdr)
  const summary = shown === null ? null : needsSummary(shown)

  function openTab(event: MouseEvent, next: View): void {
    event.preventDefault()
    show(next)
    if (next === 'projects') clear()
  }

  function openSession(address: string): void {
    show('sessions', address)
    preselect(address)
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Meerkat</h1>
        <nav className="tabs" aria-label="Views">
          {TABS.map((tab) => (
            <a
              key={tab.view}
              href={withView('', tab.view) || '/'}
              aria-current={tab.view === view ? 'page' : undefined}
              onClick={(event) => openTab(event, tab.view)}
            >
              {tab.label}
            </a>
          ))}
        </nav>
        {view === 'sessions' && summary !== null && <p className="app-summary">{summary}</p>}
      </header>
      {view === 'projects' ? (
        <ProjectsBoard projects={projects} onOpenSession={openSession} clock={clock} />
      ) : (
        <>
          <Banners herdr={herdr} stream={stream} />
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
        </>
      )}
    </div>
  )
}
