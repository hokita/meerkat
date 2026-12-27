import type { Card } from '../shared/types'
import { formatElapsed } from './elapsed'

const REPLYABLE: ReadonlySet<Card['status']> = new Set(['blocked', 'error', 'idle', 'done'])

function whereNamesRepo(card: Card): boolean {
  return card.where !== null && card.where.startsWith(`${card.repo} /`)
}

interface CardViewProps {
  card: Card
  now: number
  stale?: boolean
  onOpen: (address: string) => void
}

export function CardView({ card, now, stale = false, onOpen }: CardViewProps) {
  return (
    <button
      type="button"
      className="card"
      aria-disabled={stale ? 'true' : undefined}
      onClick={() => onOpen(card.address)}
    >
      <span className="card-name">{card.name ?? '(unnamed)'}</span>
      {!whereNamesRepo(card) && <span className="card-repo">{card.repo}</span>}
      {card.title !== null && <span className="card-title">{card.title}</span>}
      {card.progress !== null && (
        <>
          <span className="card-progress">{card.progress.text}</span>
          <span className="card-progress-age">
            updated {formatElapsed(now - card.progress.since, card.progress.sinceIsLowerBound)} ago
          </span>
        </>
      )}
      {card.lastReply !== null && (
        <span className="card-last-reply">
          {`${card.lastReply.summary} from Meerkat · ${formatElapsed(now - card.lastReply.at, false)} ago`}
        </span>
      )}
      <span className="card-place">
        {card.where === null ? card.address : `${card.address} · ${card.where}`}
      </span>
      <span className="card-footer">
        <span className={`pill pill-${card.status}`}>{card.status}</span>
        {REPLYABLE.has(card.status) && <span className="card-reply">Reply</span>}
        <span className="card-elapsed">
          {formatElapsed(now - card.since, card.sinceIsLowerBound)}
        </span>
      </span>
    </button>
  )
}
