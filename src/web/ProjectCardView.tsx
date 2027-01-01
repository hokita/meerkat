import type { DragEvent } from 'react'
import {
  STAGES,
  type Pill,
  type ProjectCard,
  type Stage,
  type WorkerChip,
} from '../shared/projects'
import { useNow } from './elapsed'
import { waitingId } from './WaitingSection'
import { RepoSwatch } from './RepoFilter'
import { pullLabel, pullNeedsAttention, stageLabel, workerLabel } from './projectLabels'

export interface CardMoves {
  onMove: (card: ProjectCard, stage: Stage) => void
  onDragStart: (card: ProjectCard) => void
}

interface ProjectCardViewProps {
  card: ProjectCard
  color: string | null
  onOpenSession?: (address: string) => void
  moves: CardMoves | null
}

const STUCK: ReadonlySet<WorkerChip['status']> = new Set(['blocked', 'error'])
const CLOCK_MS = 15_000
const ACTIVITY_CLASSES: Record<WorkerChip['status'], string> = {
  working: 'activity activity-working',
  blocked: 'activity activity-blocked',
  error: 'activity activity-blocked',
  done: 'activity activity-done',
  idle: 'activity activity-idle',
  unknown: 'activity activity-idle',
}
const PILL_CLASSES: Record<Pill['tone'], string> = {
  plain: 'pill pill-idle',
  attention: 'pill pill-attention',
  bad: 'pill pill-bad',
}

function WorkerView({
  worker,
  onOpenSession,
}: {
  worker: WorkerChip
  onOpenSession?: (address: string) => void
}) {
  const now = useNow(CLOCK_MS)
  const className = `pill worker-chip ${STUCK.has(worker.status) ? 'pill-error' : 'pill-idle'}`
  const content = (
    <>
      <span className={ACTIVITY_CLASSES[worker.status]} aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {workerLabel(worker, now)}
    </>
  )
  if (onOpenSession === undefined) return <span className={className}>{content}</span>
  return (
    <button type="button" className={className} onClick={() => onOpenSession(worker.address)}>
      {content}
    </button>
  )
}

function planName(index: number): string {
  return index === 0 ? 'Plan' : `Plan ${index + 1}`
}

function MoveMenu({ card, moves }: { card: ProjectCard; moves: CardMoves }) {
  return (
    <select
      className="move-menu"
      aria-label={`Move ${card.title} to`}
      value=""
      onChange={(event) => {
        const stage = STAGES.find((known) => known === event.target.value)
        if (stage !== undefined) moves.onMove(card, stage)
      }}
    >
      <option value="" disabled>
        Move
      </option>
      {STAGES.filter((stage) => stage !== card.stage).map((stage) => (
        <option key={stage} value={stage}>
          {stageLabel(stage)}
        </option>
      ))}
    </select>
  )
}

export function ProjectCardView({ card, color, onOpenSession, moves }: ProjectCardViewProps) {
  const { worker, pill } = card
  const startDrag = (event: DragEvent<HTMLLIElement>): void => {
    event.dataTransfer.setData('text/plain', card.id)
    event.dataTransfer.effectAllowed = 'move'
    moves?.onDragStart(card)
  }
  return (
    <li
      className="project-card"
      draggable={moves === null ? undefined : true}
      onDragStart={moves === null ? undefined : startDrag}
    >
      <div className="project-card-head">
        <p className="project-card-title">{card.title}</p>
        {moves !== null && <MoveMenu card={card} moves={moves} />}
      </div>
      <div className="project-chips">
        {card.repo !== null && (
          <span className="project-repo">
            <RepoSwatch color={color} />
            {card.repo}
          </span>
        )}
        {pill !== null && <span className={PILL_CLASSES[pill.tone]}>{pill.text}</span>}
        {card.waiting.map((n) => (
          <a key={n} className="pill pill-attention" href={`#${waitingId(n)}`}>
            needs you {n}
          </a>
        ))}
        {card.pulls.map((pull) => (
          <a
            key={pull.url}
            className={`pill ${pullNeedsAttention(pull) ? 'pill-error' : 'pill-idle'}`}
            href={pull.url}
            target="_blank"
            rel="noreferrer"
          >
            {pullLabel(pull)}
          </a>
        ))}
        {worker !== null && <WorkerView worker={worker} onOpenSession={onOpenSession} />}
        {card.link !== null && (
          <a className="pill pill-idle" href={card.link} target="_blank" rel="noreferrer">
            Link
          </a>
        )}
        {card.plans.map((plan, i) => (
          <a key={plan} className="pill pill-idle" href={plan} target="_blank" rel="noreferrer">
            {planName(i)}
          </a>
        ))}
      </div>
    </li>
  )
}
