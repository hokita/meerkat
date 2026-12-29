import { useCallback, useEffect, useState } from 'react'
import type { BoardView } from '../shared/types'
import { withView } from './view'

const PARAM = 's'

export function readSelection(search: string): string | null {
  const value = new URLSearchParams(search).get(PARAM)
  return value === null || value === '' ? null : value
}

export function withSelection(search: string, address: string | null): string {
  const params = new URLSearchParams(search)
  if (address === null) params.delete(PARAM)
  else params.set(PARAM, address)
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

export function autoSelect(board: BoardView | null, current: string | null): string | null {
  if (current !== null || board === null) return current
  const oldest = board.waiting.reduce<BoardView['waiting'][number] | null>(
    (best, card) => (best === null || card.since < best.since ? card : best),
    null
  )
  return oldest?.address ?? null
}

interface Selection {
  selected: string | null
  select: (address: string) => void
  preselect: (address: string) => void
  clear: () => void
  forget: () => void
}

function urlWith(address: string | null): string {
  return `${window.location.pathname}${withSelection(window.location.search, address)}`
}

export function useSelection(): Selection {
  const [selected, setSelected] = useState(() => readSelection(window.location.search))

  useEffect(() => {
    function onPopState() {
      setSelected(readSelection(window.location.search))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const select = useCallback((address: string) => {
    if (readSelection(window.location.search) === null) {
      window.history.pushState(null, '', urlWith(address))
    } else {
      window.history.replaceState(null, '', urlWith(address))
    }
    setSelected(address)
  }, [])

  const preselect = useCallback((address: string) => {
    window.history.replaceState(null, '', urlWith(address))
    setSelected(address)
  }, [])

  const clear = useCallback(() => {
    const search = withView(withSelection(window.location.search, null), 'sessions')
    window.history.replaceState(null, '', `${window.location.pathname}${search}`)
    setSelected(null)
  }, [])

  const forget = useCallback(() => setSelected(null), [])

  return { selected, select, preselect, clear, forget }
}
