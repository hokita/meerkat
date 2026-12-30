import { useState } from 'react'
import {
  PROJECT_STATUSES,
  type Lane,
  type ProjectStatus,
  type ProjectsView,
} from '../shared/projects'
import { ProjectCardView } from './ProjectCardView'
import { statusLabel } from './projectLabels'
import { readTimes, SourceBanners } from './SourceBanners'
import type { ProjectsState } from './useProjects'
import { WaitingList } from './WaitingList'

interface ProjectsBoardProps {
  projects: ProjectsState
  onOpenSession?: (address: string) => void
  clock: (ms: number) => string
}

const FOLDED: ReadonlySet<ProjectStatus> = new Set(['merged', 'deployed'])
const FOLDED_SHOWN = 3

function laneName(lane: Lane): string {
  return lane.repo ?? 'General'
}

function Column({
  lane,
  status,
  onOpenSession,
}: {
  lane: Lane
  status: ProjectStatus
  onOpenSession?: (address: string) => void
}) {
  const [open, setOpen] = useState(false)
  const cards = lane.cards.filter((card) => card.status === status)
  const hidden = FOLDED.has(status) && !open ? Math.max(0, cards.length - FOLDED_SHOWN) : 0
  const label = statusLabel(status)
  return (
    <div
      role="group"
      aria-label={label}
      className={cards.length === 0 ? 'project-column empty-column' : 'project-column'}
    >
      <ul className="project-cards">
        {cards.slice(0, cards.length - hidden).map((card) => (
          <ProjectCardView key={card.id} card={card} onOpenSession={onOpenSession} />
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="button" onClick={() => setOpen(true)}>
          Show {hidden} more
        </button>
      )}
    </div>
  )
}

function LaneView({
  lane,
  onOpenSession,
}: {
  lane: Lane
  onOpenSession?: (address: string) => void
}) {
  const name = laneName(lane)
  const id = `lane-${name}`
  return (
    <section className="lane" aria-labelledby={id}>
      <h2 id={id}>{name}</h2>
      <div className="project-columns">
        {PROJECT_STATUSES.map((status) => (
          <Column key={status} lane={lane} status={status} onOpenSession={onOpenSession} />
        ))}
      </div>
    </section>
  )
}

function Board({
  view,
  onOpenSession,
  clock,
}: {
  view: ProjectsView
  onOpenSession?: (address: string) => void
  clock: (ms: number) => string
}) {
  return (
    <>
      <WaitingList items={view.waiting} />
      {view.lanes.length === 0 ? (
        <p className="empty">No active tasks, pull requests or workers</p>
      ) : (
        <>
          <div className="project-column-heads" aria-hidden="true">
            {PROJECT_STATUSES.map((status) => (
              <span key={status}>{statusLabel(status)}</span>
            ))}
          </div>
          {view.lanes.map((lane) => (
            <LaneView key={laneName(lane)} lane={lane} onOpenSession={onOpenSession} />
          ))}
        </>
      )}
      <footer className="projects-footer">
        {view.quiet.length > 0 && <p>Nothing open: {view.quiet.join(', ')}</p>}
        <p>{readTimes(view.sources, clock)}</p>
      </footer>
    </>
  )
}

export function ProjectsBoard({ projects, onOpenSession, clock }: ProjectsBoardProps) {
  if (projects.state === 'loading') {
    return (
      <p className="projects-loading" role="status">
        Loading projects
      </p>
    )
  }
  const { view } = projects
  return (
    <main className="projects">
      <SourceBanners lost={projects.state === 'lost'} sources={view?.sources ?? []} clock={clock} />
      {view !== null && <Board view={view} onOpenSession={onOpenSession} clock={clock} />}
    </main>
  )
}
