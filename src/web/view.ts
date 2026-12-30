import { useCallback, useEffect, useState } from 'react'
import { TIMELINE_PARAMS } from './timelineFilters'

export type View = 'projects' | 'sessions' | 'timeline' | 'deploys'

const VIEW = 'view'
const SELECTION = 's'

export function readView(search: string): View {
  const params = new URLSearchParams(search)
  const named = params.get(VIEW)
  if (named === 'timeline' || named === 'deploys') return named
  return params.get(VIEW) === 'sessions' || params.has(SELECTION) ? 'sessions' : 'projects'
}

export function withView(search: string, view: View, address?: string): string {
  const params = new URLSearchParams(search)
  const filtered = view === 'timeline' || view === 'deploys'
  if (!filtered) for (const name of TIMELINE_PARAMS) params.delete(name)
  if (view === 'projects') {
    params.delete(VIEW)
    params.delete(SELECTION)
  } else if (filtered) {
    params.set(VIEW, view)
    params.delete(SELECTION)
  } else {
    params.set(VIEW, view)
    if (address !== undefined) params.set(SELECTION, address)
  }
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

export function useView(): { view: View; show: (view: View, address?: string) => void } {
  const [view, setView] = useState(() => readView(window.location.search))

  useEffect(() => {
    const onPopState = (): void => setView(readView(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const show = useCallback((next: View, address?: string) => {
    const search = withView(window.location.search, next, address)
    window.history.pushState(null, '', `${window.location.pathname}${search}`)
    setView(next)
  }, [])

  return { view, show }
}
