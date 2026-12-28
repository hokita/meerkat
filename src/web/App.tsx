import { Banners } from './Banners'
import { useNow } from './elapsed'
import { Inbox } from './Inbox'
import { useSelection } from './selection'
import { needsSummary, shownBoard } from './SessionList'
import { useMeerkatStream } from './useMeerkatStream'

export function App() {
  const { board, herdr, stream } = useMeerkatStream()
  const now = useNow()
  const { selected, select, preselect, clear } = useSelection()
  const stale = herdr === 'disconnected' || stream === 'lost'
  const shown = shownBoard(board, herdr)
  const summary = shown === null ? null : needsSummary(shown)

  return (
    <div className="app">
      <header className="app-header">
        <h1>Meerkat</h1>
        {summary !== null && <p className="app-summary">{summary}</p>}
      </header>
      <Banners herdr={herdr} stream={stream} />
      <Inbox
        board={shown}
        now={now}
        stale={stale}
        herdrConnected={herdr === 'connected' && stream !== 'lost'}
        selected={selected}
        onSelect={select}
        onAutoSelect={preselect}
        onBack={clear}
      />
    </div>
  )
}
