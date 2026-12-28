import type { Card } from '../shared/types'
import { formatElapsed } from './elapsed'

interface SessionRowProps {
  card: Card
  now: number
  stale: boolean
  selected: boolean
  onOpen: (address: string) => void
}

export function SessionRow({ card, now, stale, selected, onOpen }: SessionRowProps) {
  return (
    <button
      type="button"
      className="row"
      data-address={card.address}
      aria-current={selected ? 'true' : undefined}
      aria-disabled={stale ? 'true' : undefined}
      onClick={() => onOpen(card.address)}
    >
      <span className="row-name">{card.name ?? '(unnamed)'}</span>
      <span className="row-title">{card.title}</span>
      {card.question !== null && <span className="row-question">{card.question}</span>}
      <span className="row-status">
        {card.status === 'error' && <span className="pill pill-error">error</span>}
        <span className="row-age">{formatElapsed(now - card.since, card.sinceIsLowerBound)}</span>
      </span>
    </button>
  )
}
