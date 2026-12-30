import { useCallback, useEffect, useState } from 'react'

export const RANGES = ['today', '7d', '30d'] as const
export type Range = (typeof RANGES)[number]

export interface TimelineFilters {
  range: Range
  repo: string | null
}

const RANGE = 'range'
const REPO = 'repo'
const DEFAULT_RANGE: Range = '7d'
export const TIMELINE_PARAMS = [RANGE, REPO] as const

function isRange(value: string | null): value is Range {
  return RANGES.some((range) => range === value)
}

export function readFilters(search: string): TimelineFilters {
  const params = new URLSearchParams(search)
  const range = params.get(RANGE)
  const repo = params.get(REPO)
  return { range: isRange(range) ? range : DEFAULT_RANGE, repo: repo === '' ? null : repo }
}

export function withFilters(search: string, { range, repo }: TimelineFilters): string {
  const params = new URLSearchParams(search)
  if (range === DEFAULT_RANGE) params.delete(RANGE)
  else params.set(RANGE, range)
  if (repo === null) params.delete(REPO)
  else params.set(REPO, repo)
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

export function useTimelineFilters(): {
  filters: TimelineFilters
  setFilters: (next: TimelineFilters) => void
} {
  const [filters, set] = useState(() => readFilters(window.location.search))

  useEffect(() => {
    const onPopState = (): void => set(readFilters(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const setFilters = useCallback((next: TimelineFilters) => {
    const search = withFilters(window.location.search, next)
    window.history.pushState(null, '', `${window.location.pathname}${search}`)
    set(next)
  }, [])

  return { filters, setFilters }
}
