import { useEffect, useRef, useState } from 'react'
import type { BoardView, Card, ReplyRequest } from '../shared/types'
import type { ReplyResult } from './replyApi'
import { SessionList } from './SessionList'
import { SessionPane } from './SessionPane'
import { autoSelect } from './selection'

const NARROW_QUERY = '(max-width: 899px)'
const PICK_A_SESSION = 'Select a session to read its output and reply.'

interface InboxProps {
  board: BoardView | null
  now: number
  stale: boolean
  herdrConnected: boolean
  selected: string | null
  onSelect: (address: string) => void
  onAutoSelect: (address: string) => void
  onBack: () => void
  isNarrow?: () => boolean
  fetchOutput?: (address: string) => Promise<Response>
  send?: (address: string, request: ReplyRequest) => Promise<ReplyResult>
}

function matchesNarrow(): boolean {
  return window.matchMedia(NARROW_QUERY).matches
}

function findCard(board: BoardView, address: string): Card | null {
  const all = [...board.waiting, ...board.done, ...board.working, ...board.idle]
  return all.find((card) => card.address === address) ?? null
}

function hasSessions(board: BoardView): boolean {
  return board.waiting.length + board.done.length + board.working.length + board.idle.length > 0
}

export function Inbox({
  board,
  now,
  stale,
  herdrConnected,
  selected,
  onSelect,
  onAutoSelect,
  onBack,
  isNarrow = matchesNarrow,
  fetchOutput,
  send,
}: InboxProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const pendingRowFocus = useRef<string | null>(null)
  const [paneTakesFocus, setPaneTakesFocus] = useState(false)

  function focusRow(address: string): boolean {
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-address="${CSS.escape(address)}"]`
    )
    row?.focus()
    return row !== undefined && row !== null
  }

  useEffect(() => {
    const next = autoSelect(board, selected)
    if (next !== null && next !== selected && !isNarrow()) onAutoSelect(next)
  }, [board, selected, isNarrow, onAutoSelect])

  useEffect(() => {
    const address = pendingRowFocus.current
    if (address !== null && focusRow(address)) pendingRowFocus.current = null
  })

  function back() {
    pendingRowFocus.current = selected
    onBack()
  }

  useEffect(() => {
    if (selected === null) return
    const address = selected
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (isNarrow()) {
        pendingRowFocus.current = address
        onBack()
      } else {
        focusRow(address)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selected, isNarrow, onBack])

  function select(address: string) {
    setPaneTakesFocus(isNarrow())
    onSelect(address)
  }

  const showPane = board !== null && selected !== null
  const empty = board !== null && !hasSessions(board) && !showPane
  return (
    <div
      className="inbox"
      data-view={showPane ? 'detail' : 'list'}
      data-empty={empty ? 'true' : undefined}
    >
      <div className="inbox-list" ref={listRef}>
        <SessionList board={board} now={now} stale={stale} selected={selected} onOpen={select} />
      </div>
      <div className="inbox-pane">
        {showPane ? (
          <SessionPane
            key={selected}
            address={selected}
            card={findCard(board, selected)}
            onBack={back}
            takeFocus={paneTakesFocus}
            herdrConnected={herdrConnected}
            fetchOutput={fetchOutput}
            send={send}
          />
        ) : (
          board !== null && !empty && <p className="pane-empty">{PICK_A_SESSION}</p>
        )}
      </div>
    </div>
  )
}
