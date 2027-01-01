import { useState, type DragEvent } from 'react'
import type { ProjectCard, Stage } from '../shared/projects'
import { ProjectCardView, type CardMoves } from './ProjectCardView'
import { stageLabel } from './projectLabels'
import type { ColorOf } from './repoColors'

interface StageLaneProps {
  stage: Stage
  cards: readonly ProjectCard[]
  colorOf: ColorOf
  onOpenSession?: (address: string) => void
  cardMoves: (card: ProjectCard) => CardMoves | null
  onDrop: ((stage: Stage) => void) | null
}

const DONE_FIRST = 5
const DONE_STEP = 20

export function laneId(stage: Stage): string {
  return `stage-${stage}`
}

function DoneFold({
  total,
  limit,
  onLimit,
}: {
  total: number
  limit: number
  onLimit: (limit: number) => void
}) {
  const hidden = Math.max(0, total - limit)
  const more = Math.min(DONE_STEP, hidden)
  return (
    <>
      {more > 0 && (
        <button type="button" className="button" onClick={() => onLimit(limit + more)}>
          Show {more} more
        </button>
      )}
      {limit > DONE_FIRST && total > DONE_FIRST && (
        <button type="button" className="button" onClick={() => onLimit(DONE_FIRST)}>
          Show fewer
        </button>
      )}
    </>
  )
}

export function StageLane({
  stage,
  cards,
  colorOf,
  onOpenSession,
  cardMoves,
  onDrop,
}: StageLaneProps) {
  const [limit, setLimit] = useState(DONE_FIRST)
  const [over, setOver] = useState(false)
  const shown = stage === 'done' ? cards.slice(0, limit) : cards
  const headingId = `${laneId(stage)}-heading`
  const accept = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setOver(true)
  }
  const drop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault()
    setOver(false)
    onDrop?.(stage)
  }
  return (
    <section
      id={laneId(stage)}
      className={over ? 'stage-lane drop-target' : 'stage-lane'}
      aria-labelledby={headingId}
      onDragOver={onDrop === null ? undefined : accept}
      onDragLeave={onDrop === null ? undefined : () => setOver(false)}
      onDrop={onDrop === null ? undefined : drop}
    >
      <h2 id={headingId}>
        {stageLabel(stage)} <span className="stage-count">{cards.length}</span>
      </h2>
      {cards.length === 0 ? (
        <p className="stage-empty">Nothing here</p>
      ) : (
        <ul className="project-cards">
          {shown.map((card) => (
            <ProjectCardView
              key={card.id}
              card={card}
              color={colorOf(card.repo)}
              onOpenSession={onOpenSession}
              moves={cardMoves(card)}
            />
          ))}
        </ul>
      )}
      {stage === 'done' && <DoneFold total={cards.length} limit={limit} onLimit={setLimit} />}
    </section>
  )
}
