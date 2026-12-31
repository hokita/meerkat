import { useState, type DragEvent } from 'react'
import type { ProjectCard, Stage } from '../shared/projects'
import { ProjectCardView, type CardMoves } from './ProjectCardView'
import { stageLabel } from './projectLabels'

interface StageLaneProps {
  stage: Stage
  cards: readonly ProjectCard[]
  onOpenSession?: (address: string) => void
  cardMoves: (card: ProjectCard) => CardMoves | null
  onDrop: ((stage: Stage) => void) | null
}

const DONE_SHOWN = 5

export function laneId(stage: Stage): string {
  return `stage-${stage}`
}

export function StageLane({ stage, cards, onOpenSession, cardMoves, onDrop }: StageLaneProps) {
  const [open, setOpen] = useState(false)
  const [over, setOver] = useState(false)
  const hidden = stage === 'done' && !open ? Math.max(0, cards.length - DONE_SHOWN) : 0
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
          {cards.slice(0, cards.length - hidden).map((card) => (
            <ProjectCardView
              key={card.id}
              card={card}
              onOpenSession={onOpenSession}
              moves={cardMoves(card)}
            />
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button type="button" className="button" onClick={() => setOpen(true)}>
          Show {hidden} more
        </button>
      )}
    </section>
  )
}
