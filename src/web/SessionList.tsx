import type { BoardView, Card, HerdrConnection } from '../shared/types'
import { SessionRow } from './SessionRow'

interface SessionListProps {
  board: BoardView | null
  now: number
  stale: boolean
  selected: string | null
  onOpen: (address: string) => void
}

interface GroupProps {
  title: string
  cards: Card[]
  now: number
  stale: boolean
  selected: string | null
  onOpen: (address: string) => void
}

const GROUPS = [
  { title: 'Waiting for you', key: 'waiting' },
  { title: 'Done', key: 'done' },
  { title: 'Working', key: 'working' },
  { title: 'Idle', key: 'idle' },
] as const

const NO_SESSIONS = 'No agent sessions yet. One appears here when Herdr reports its status.'

export function shownBoard(
  board: BoardView | null,
  herdr: HerdrConnection | null
): BoardView | null {
  return herdr === null || herdr === 'connecting' ? null : board
}

function Group({ title, cards, now, stale, selected, onOpen }: GroupProps) {
  const headingId = `group-${title.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <section className="group" aria-labelledby={headingId}>
      <h2 className="group-heading">
        <span id={headingId}>{title}</span>
        <span className="badge">{cards.length}</span>
      </h2>
      {cards.length === 0 ? (
        <p className="group-empty">Nothing here</p>
      ) : (
        <ul className="group-rows">
          {cards.map((card) => (
            <li key={card.address}>
              <SessionRow
                card={card}
                now={now}
                stale={stale}
                selected={card.address === selected}
                onOpen={onOpen}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ListSkeleton() {
  return (
    <div className="session-list" aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading sessions…
      </p>
      {GROUPS.map(({ title }) => (
        <div className="group" key={title}>
          <h2 className="group-heading">{title}</h2>
          <div className="row-skeleton" />
        </div>
      ))}
    </div>
  )
}

export function isEmptyBoard(board: BoardView): boolean {
  return GROUPS.every(({ key }) => board[key].length === 0)
}

export function SessionList({ board, now, stale, selected, onOpen }: SessionListProps) {
  if (board === null) return <ListSkeleton />
  if (isEmptyBoard(board)) {
    return (
      <div className="board-empty">
        <p className="empty">{NO_SESSIONS}</p>
      </div>
    )
  }
  return (
    <div className="session-list">
      {GROUPS.map(({ title, key }) => (
        <Group
          key={key}
          title={title}
          cards={board[key]}
          now={now}
          stale={stale}
          selected={selected}
          onOpen={onOpen}
        />
      ))}
    </div>
  )
}

export function needsSummary(board: BoardView): string | null {
  if (isEmptyBoard(board)) return null
  const waiting = board.waiting.length
  const need =
    waiting === 0
      ? 'Nothing needs you'
      : `${String(waiting)} ${waiting === 1 ? 'needs' : 'need'} you`
  const working = board.working.length
  return working === 0 ? need : `${need} · ${String(working)} working`
}
