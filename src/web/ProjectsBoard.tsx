import { useEffect, useRef, useState } from 'react'
import { STAGES, type ProjectCard, type ProjectsView, type Stage } from '../shared/projects'
import type { CardMoves } from './ProjectCardView'
import { stageLabel } from './projectLabels'
import { readTimes, SourceBanners } from './SourceBanners'
import { laneId, StageLane } from './StageLane'
import { canMove } from './ticketsApi'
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
  const lanes = byStage(view.cards)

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
      <LaneBar lanes={lanes} />
      <div className="stage-lanes">
        {STAGES.map((stage) => (
          <StageLane
            key={stage}
            stage={stage}
            cards={lanes[stage]}
            onOpenSession={onOpenSession}
            cardMoves={cardMoves}
            onDrop={onMove === undefined ? null : drop}
          />
        ))}
      </div>
      <footer className="projects-footer">
        <p>{readTimes(view.sources, clock)}</p>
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
