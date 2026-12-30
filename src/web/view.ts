import { useCallback, useEffect, useState } from 'react'
import { TIMELINE_PARAMS } from './timelineFilters'

export type View = 'projects' | 'sessions' | 'timeline'

const VIEW = 'view'
const SELECTION = 's'

export function readView(search: string): View {
  const params = new URLSearchParams(search)
  if (params.get(VIEW) === 'timeline') return 'timeline'
  return params.get(VIEW) === 'sessions' || params.has(SELECTION) ? 'sessions' : 'projects'
}

export function withView(search: string, view: View, address?: string): string {
  const params = new URLSearchParams(search)
  if (view !== 'timeline') for (const name of TIMELINE_PARAMS) params.delete(name)
  if (view === 'projects') {
    params.delete(VIEW)
    params.delete(SELECTION)
  } else if (view === 'timeline') {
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
