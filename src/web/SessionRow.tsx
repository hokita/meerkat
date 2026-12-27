import type { Card } from '../shared/types'
import { formatElapsed } from './elapsed'

interface SessionRowProps {
  card: Card
  now: number
  stale: boolean
  onOpen: (address: string) => void
}

export function SessionRow({ card, now, stale, onOpen }: SessionRowProps) {
  return (
    <button
      type="button"
      className="row"
      aria-disabled={stale ? 'true' : undefined}
      onClick={() => onOpen(card.address)}
    >
      <span className="row-name">{card.name ?? '(unnamed)'}</span>
      <span className="row-title">{card.title}</span>
      <span className="row-status">
        {card.status === 'error' && <span className="pill pill-error">error</span>}
        <span className="row-age">{formatElapsed(now - card.since, card.sinceIsLowerBound)}</span>
      </span>
    </button>
  )
}
