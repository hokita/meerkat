import type { Card } from '../shared/types'
import { formatElapsed } from './elapsed'

interface SessionMetaProps {
  card: Card
  now: number
}

function whereNamesRepo(card: Card): boolean {
  return card.where !== null && card.where.startsWith(`${card.repo} /`)
}

export function SessionMeta({ card, now }: SessionMetaProps) {
  return (
    <div className="meta">
      <span className="meta-place">
        {card.where === null ? card.address : `${card.address} · ${card.where}`}
      </span>
      {!whereNamesRepo(card) && <span className="meta-repo">{card.repo}</span>}
      {card.progress !== null && (
        <span className="meta-line">
          <span className="meta-progress">{card.progress.text}</span>
          <span className="meta-age">
            updated {formatElapsed(now - card.progress.since, card.progress.sinceIsLowerBound)} ago
          </span>
        </span>
      )}
      {card.lastReply !== null && (
        <span className="meta-last-reply">
          {`${card.lastReply.summary} from Meerkat · ${formatElapsed(now - card.lastReply.at, false)} ago`}
        </span>
      )}
    </div>
  )
}
