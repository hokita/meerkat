import type { ProjectCard, WorkerChip } from '../shared/projects'
import { pullLabel, pullNeedsAttention, statusLabel, workerLabel } from './projectLabels'

interface ProjectCardViewProps {
  card: ProjectCard
  onOpenSession?: (address: string) => void
}

const STUCK: ReadonlySet<WorkerChip['status']> = new Set(['blocked', 'error'])

function WorkerView({
  worker,
  onOpenSession,
}: {
  worker: WorkerChip
  onOpenSession?: (address: string) => void
}) {
  const className = `pill ${STUCK.has(worker.status) ? 'pill-error' : 'pill-idle'}`
  if (onOpenSession === undefined) return <span className={className}>{workerLabel(worker)}</span>
  return (
    <button type="button" className={className} onClick={() => onOpenSession(worker.address)}>
      {workerLabel(worker)}
    </button>
  )
}

function planName(index: number): string {
  return index === 0 ? 'Plan' : `Plan ${index + 1}`
}

export function ProjectCardView({ card, onOpenSession }: ProjectCardViewProps) {
  const { worker } = card
  return (
    <li className="project-card">
      <p className="project-card-title">{card.title}</p>
      <div className="project-chips">
        <span className="pill pill-idle project-status">{statusLabel(card.status)}</span>
        {card.waiting.map((n) => (
          <span key={n} className="pill pill-error">
            needs you {n}
          </span>
        ))}
        {card.reason !== null && <span className="pill pill-error">{card.reason}</span>}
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
        {card.plans.map((plan, i) => (
          <a key={plan} className="pill pill-idle" href={plan} target="_blank" rel="noreferrer">
            {planName(i)}
          </a>
        ))}
      </div>
    </li>
  )
}
