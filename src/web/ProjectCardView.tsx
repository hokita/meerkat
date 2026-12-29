import type { ProjectCard } from '../shared/projects'
import { pullLabel, pullNeedsAttention, statusLabel, workerLabel } from './projectLabels'

interface ProjectCardViewProps {
  card: ProjectCard
  onOpenSession: (address: string) => void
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
        {worker !== null && (
          <button
            type="button"
            className="pill pill-idle"
            onClick={() => onOpenSession(worker.address)}
          >
            {workerLabel(worker)}
          </button>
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
