import { useCallback, useEffect, useState } from 'react'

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

interface Selection {
  selected: string | null
  select: (address: string) => void
  clear: () => void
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

  const clear = useCallback(() => {
    window.history.replaceState(null, '', urlWith(null))
    setSelected(null)
  }, [])

  return { selected, select, clear }
}
