import { useEffect, useRef, useState } from 'react'
import {
  STAGES,
  type HiddenProject,
  type ProjectCard,
  type ProjectsView,
  type Stage,
} from '../shared/projects'
import type { CardMoves } from './ProjectCardView'
import { stageLabel } from './projectLabels'
import { repoColors } from './repoColors'
import { RepoFilter, type RepoCount } from './RepoFilter'
import { readTimes, SourceBanners } from './SourceBanners'
import { laneId, StageLane } from './StageLane'
import { canMove } from './ticketsApi'
import { useChosenRepo } from './useChosenRepo'
import { WaitingSection } from './WaitingSection'
import type { ProjectsState } from './useProjects'

type MoveCard = (card: ProjectCard, stage: Stage) => Promise<string | null>

interface ProjectsBoardProps {
  projects: ProjectsState
  onOpenSession?: (address: string) => void
  onMove?: MoveCard
  clock: (ms: number) => string
}

function byStage(cards: readonly ProjectCard[]): Record<Stage, ProjectCard[]> {
  const lanes: Record<Stage, ProjectCard[]> = {
    todo: [],
    dev: [],
    test: [],
    review: [],
    'pre-deploy': [],
    deploying: [],
    done: [],
  }
  for (const card of cards) lanes[card.stage].push(card)
  return lanes
}

function repoCounts(cards: readonly ProjectCard[], projects: readonly string[]): RepoCount[] {
  const counts = new Map<string, number>()
  for (const { repo } of cards) if (repo !== null) counts.set(repo, (counts.get(repo) ?? 0) + 1)
  const rank = (repo: string): number => {
    const index = projects.indexOf(repo)
    return index < 0 ? projects.length : index
  }
  return [...counts]
    .map(([repo, count]) => ({ repo, cards: count }))
    .sort((a, b) => rank(a.repo) - rank(b.repo) || a.repo.localeCompare(b.repo))
}

function ticketCount(tickets: number): string {
  return tickets === 1 ? '1 ticket' : `${tickets} tickets`
}

function HiddenNote({ hidden }: { hidden: readonly HiddenProject[] }) {
  if (hidden.length === 0) return null
  const names = hidden.map(({ project, tickets }) => `${project} (${ticketCount(tickets)})`)
  return <p>Not in MEERKAT_PROJECTS, so not shown: {names.join(', ')}</p>
}

function LaneBar({ lanes }: { lanes: Record<Stage, ProjectCard[]> }) {
  return (
    <nav className="lane-bar" aria-label="Lanes">
      {STAGES.map((stage) => (
        <button
          key={stage}
          type="button"
          onClick={() => document.getElementById(laneId(stage))?.scrollIntoView({ block: 'start' })}
        >
          {stageLabel(stage)} <span className="stage-count">{lanes[stage].length}</span>
        </button>
      ))}
    </nav>
  )
}

function Board({
  view,
  onOpenSession,
  onMove,
  clock,
}: {
  view: ProjectsView
  onOpenSession?: (address: string) => void
  onMove?: MoveCard
  clock: (ms: number) => string
}) {
  const dragged = useRef<ProjectCard | null>(null)
  const pinning = useRef(new Set<string>())
  const [problem, setProblem] = useState<string | null>(null)
  const [chosen, choose] = useChosenRepo()
  const repos = repoCounts(view.cards, view.projects)
  const shownRepo = repos.some(({ repo }) => repo === chosen) ? chosen : null
  const colorOf = repoColors(view.projects)
  const lanes = byStage(
    shownRepo === null ? view.cards : view.cards.filter((card) => card.repo === shownRepo)
  )

  useEffect(() => {
    const shown = new Set(view.cards.map((card) => card.id))
    for (const id of pinning.current) if (!shown.has(id)) pinning.current.delete(id)
  }, [view.cards])

  const move = (card: ProjectCard, stage: Stage): void => {
    if (onMove === undefined || pinning.current.has(card.id)) return
    const pin = card.ticket === null
    if (pin) pinning.current.add(card.id)
    setProblem(null)
    void onMove(card, stage).then((failure) => {
      if (failure !== null) pinning.current.delete(card.id)
      setProblem(failure)
    })
  }
  const cardMoves = (card: ProjectCard): CardMoves | null =>
    onMove === undefined || !canMove(card)
      ? null
      : { onMove: move, onDragStart: (started) => (dragged.current = started) }
  const drop = (stage: Stage): void => {
    const card = dragged.current
    dragged.current = null
    if (card !== null && card.stage !== stage) move(card, stage)
  }

  return (
    <>
      {problem !== null && (
        <p className="banner" role="alert">
          {problem}
        </p>
      )}
      <WaitingSection items={view.waiting} />
      <RepoFilter
        repos={repos}
        total={view.cards.length}
        chosen={shownRepo}
        colorOf={colorOf}
        onChoose={choose}
      />
      <LaneBar lanes={lanes} />
      <div className="stage-lanes">
        {STAGES.map((stage) => (
          <StageLane
            key={stage}
            stage={stage}
            cards={lanes[stage]}
            colorOf={colorOf}
            onOpenSession={onOpenSession}
            cardMoves={cardMoves}
            onDrop={onMove === undefined ? null : drop}
          />
        ))}
      </div>
      <footer className="projects-footer">
        <p>{readTimes(view.sources, clock)}</p>
        <HiddenNote hidden={view.hidden} />
      </footer>
    </>
  )
}

export function ProjectsBoard({ projects, onOpenSession, onMove, clock }: ProjectsBoardProps) {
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
      {view !== null && (
        <Board view={view} onOpenSession={onOpenSession} onMove={onMove} clock={clock} />
      )}
    </main>
  )
}
