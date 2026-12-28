import { Banners } from './Banners'
import { useNow } from './elapsed'
import { Inbox } from './Inbox'
import { useSelection } from './selection'
import { shownBoard } from './SessionList'
import { useMeerkatStream } from './useMeerkatStream'

export function App() {
  const { board, herdr, stream } = useMeerkatStream()
  const now = useNow()
  const { selected, select, clear } = useSelection()
  const stale = herdr === 'disconnected' || stream === 'lost'

  return (
    <div className="app">
      <header className="app-header">
        <h1>Meerkat</h1>
      </header>
      <Banners herdr={herdr} stream={stream} />
      <Inbox
        board={shownBoard(board, herdr)}
        now={now}
        stale={stale}
        herdrConnected={herdr === 'connected' && stream !== 'lost'}
        selected={selected}
        onSelect={select}
        onBack={clear}
      />
    </div>
  )
}
