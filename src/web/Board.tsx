import type { BoardView, Card, HerdrConnection } from '../shared/types'
import { CardView } from './Card'

interface BoardProps {
  board: BoardView | null
  now: number
  stale: boolean
  onOpen: (address: string) => void
}

interface ColumnProps {
  title: string
  cards: Card[]
  now: number
  stale: boolean
  onOpen: (address: string) => void
}

const COLUMNS = [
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

function ColumnView({ title, cards, now, stale, onOpen }: ColumnProps) {
  const headingId = `column-${title.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <section className="column" aria-labelledby={headingId}>
      <h2 className="column-heading">
        <span id={headingId}>{title}</span>
        <span className="badge">{cards.length}</span>
      </h2>
      <div className="column-cards">
        {cards.length === 0 && <p className="empty">Nothing here</p>}
        {cards.map((card) => (
          <CardView key={card.address} card={card} now={now} stale={stale} onOpen={onOpen} />
        ))}
      </div>
    </section>
  )
}

function BoardSkeleton() {
  return (
    <div className="board" aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading sessions…
      </p>
      {COLUMNS.map(({ title }) => (
        <div className="column" key={title}>
          <h2 className="column-heading">{title}</h2>
          <div className="column-cards">
            <div className="card-skeleton" />
          </div>
        </div>
      ))}
    </div>
  )
}

function isEmpty(board: BoardView): boolean {
  return COLUMNS.every(({ key }) => board[key].length === 0)
}

export function Board({ board, now, stale, onOpen }: BoardProps) {
  if (board === null) return <BoardSkeleton />
  if (isEmpty(board)) {
    return (
      <div className="board-empty">
        <p className="empty">{NO_SESSIONS}</p>
      </div>
    )
  }
  return (
    <div className="board">
      {COLUMNS.map(({ title, key }) => (
        <ColumnView
          key={key}
          title={title}
          cards={board[key]}
          now={now}
          stale={stale}
          onOpen={onOpen}
        />
      ))}
    </div>
  )
}
