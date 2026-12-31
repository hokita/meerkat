import { useEffect, useState } from 'react'
import type { BoardView, HerdrConnection } from '../shared/types'
import { openEventStream } from './eventStream'
import { parseBoardView, parseConnection } from './parse'

export type StreamState = 'connecting' | 'open' | 'lost'

export interface MeerkatStream {
  board: BoardView | null
  herdr: HerdrConnection | null
  stream: StreamState
}

export function useMeerkatStream(url = '/api/events'): MeerkatStream {
  const [board, setBoard] = useState<BoardView | null>(null)
  const [herdr, setHerdr] = useState<HerdrConnection | null>(null)
  const [stream, setStream] = useState<StreamState>('connecting')

  useEffect(
    () =>
      openEventStream(url, {
        onOpen: () => setStream('open'),
        onLost: () => setStream('lost'),
        events: {
          board: (data) => {
            const next = parseBoardView(data)
            if (next !== null) setBoard(next)
          },
          connection: (data) => {
            const next = parseConnection(data)
            if (next !== null) setHerdr(next)
          },
        },
      }),
    [url]
  )

  return { board, herdr, stream }
}
