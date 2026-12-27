import { useState } from 'react'
import type { BoardView, Card } from '../shared/types'
import { Banners } from './Banners'
import { SessionList, shownBoard } from './SessionList'
import { useNow } from './elapsed'
import { OutputDrawer } from './OutputDrawer'
import { useMeerkatStream } from './useMeerkatStream'

function findCard(board: BoardView | null, address: string | null): Card | null {
  if (board === null || address === null) return null
  const all = [...board.waiting, ...board.done, ...board.working, ...board.idle]
  return all.find((card) => card.address === address) ?? null
}

export function App() {
  const { board, herdr, stream } = useMeerkatStream()
  const now = useNow()
  const [openAddress, setOpenAddress] = useState<string | null>(null)
  const stale = herdr === 'disconnected' || stream === 'lost'

  return (
    <>
      <header className="app-header">
        <h1>Meerkat</h1>
      </header>
      <Banners herdr={herdr} stream={stream} />
      <SessionList
        board={shownBoard(board, herdr)}
        now={now}
        stale={stale}
        onOpen={setOpenAddress}
      />
      {openAddress !== null && (
        <OutputDrawer
          key={openAddress}
          address={openAddress}
          card={findCard(board, openAddress)}
          onClose={() => setOpenAddress(null)}
          herdrConnected={herdr === 'connected' && stream !== 'lost'}
        />
      )}
    </>
  )
}
