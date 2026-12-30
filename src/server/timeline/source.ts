import type { Deploy, Landing } from '../../shared/timeline.js'
import type { FetchEvents, FetchWindow, RepoEvents } from './github-events.js'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
export const TIMELINE_DAYS = 30
const KEPT_MS = TIMELINE_DAYS * DAY_MS
const MIN_GAP_MS = 2 * MINUTE_MS
const AFTER_PUSH_MS = 15 * MINUTE_MS
const DAY_WINDOW_MAX_AGE_MS = 23 * 60 * MINUTE_MS

export interface RepoPush {
  name: string
  fullName: string
  pushedAt: string | null
}

export type TimelineReading =
  | { state: 'loading'; events: ReadonlyMap<string, RepoEvents> }
  | { state: 'ok'; events: ReadonlyMap<string, RepoEvents>; checkedAt: number }
  | {
      state: 'unreachable'
      events: ReadonlyMap<string, RepoEvents>
      error: string
      checkedAt: number | null
    }

export interface TimelineSource {
  refresh(): Promise<void>
  current(): TimelineReading
}

interface TimelineSourceOptions {
  repos: () => readonly RepoPush[] | null
  fetchEvents: FetchEvents
  now: () => number
}

interface CacheEntry {
  events: RepoEvents
  fetchedAt: number | null
  attemptedAt: number
  error: string | null
}

const newestFirst = (a: { at: string }, b: { at: string }): number => b.at.localeCompare(a.at)

function mergeById<T extends Landing | Deploy>(kept: readonly T[], fresh: readonly T[]): T[] {
  const byId = new Map(kept.map((event) => [event.id, event]))
  for (const event of fresh) byId.set(event.id, event)
  return [...byId.values()].sort(newestFirst)
}

function within<T extends { at: string }>(events: readonly T[], since: number): T[] {
  return events.filter((event) => Date.parse(event.at) >= since)
}

function isDue(entry: CacheEntry | undefined, pushedAt: number, now: number): boolean {
  if (entry === undefined) return true
  if (now - entry.attemptedAt < MIN_GAP_MS) return false
  if (entry.fetchedAt === null || pushedAt > entry.fetchedAt) return true
  if (now - pushedAt < AFTER_PUSH_MS) return true
  return entry.events.deploys.some((deploy) => deploy.result === 'running')
}

function windowFor(entry: CacheEntry | undefined, now: number): FetchWindow {
  const fetchedAt = entry?.fetchedAt ?? null
  return fetchedAt !== null && now - fetchedAt < DAY_WINDOW_MAX_AGE_MS ? 'day' : 'month'
}

export function createTimelineSource({
  repos,
  fetchEvents,
  now,
}: TimelineSourceOptions): TimelineSource {
  const cache = new Map<string, CacheEntry>()
  let refreshedAt: number | null = null
  let lastGoodAt: number | null = null
  let refreshing = false

  async function fetchRepo(repo: RepoPush, at: number): Promise<void> {
    const entry = cache.get(repo.name)
    const kept = entry?.events ?? { landings: [], deploys: [] }
    try {
      const fresh = await fetchEvents(repo.fullName, windowFor(entry, at), at)
      cache.set(repo.name, {
        events: {
          landings: mergeById(kept.landings, fresh.landings),
          deploys: mergeById(kept.deploys, fresh.deploys),
        },
        fetchedAt: at,
        attemptedAt: at,
        error: null,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      cache.set(repo.name, {
        events: kept,
        fetchedAt: entry?.fetchedAt ?? null,
        attemptedAt: at,
        error: `${repo.name}: ${message}`,
      })
    }
  }

  async function refreshDue(list: readonly RepoPush[]): Promise<void> {
    const at = now()
    for (const repo of list) {
      if (repo.pushedAt === null) continue
      const pushedAt = Date.parse(repo.pushedAt)
      if (at - pushedAt > KEPT_MS) continue
      if (isDue(cache.get(repo.name), pushedAt, at)) await fetchRepo(repo, at)
    }
    refreshedAt = at
    if (errors().length === 0) lastGoodAt = at
  }

  function errors(): string[] {
    return [...cache.values()].flatMap((entry) => (entry.error === null ? [] : [entry.error]))
  }

  function trimmed(): Map<string, RepoEvents> {
    const since = now() - KEPT_MS
    return new Map(
      [...cache].map(([name, { events }]) => [
        name,
        { landings: within(events.landings, since), deploys: within(events.deploys, since) },
      ])
    )
  }

  return {
    async refresh() {
      const list = repos()
      if (list === null || refreshing) return
      refreshing = true
      try {
        await refreshDue(list)
      } finally {
        refreshing = false
      }
    },
    current() {
      const events = trimmed()
      if (refreshedAt === null) return { state: 'loading', events }
      const [error] = errors()
      if (error !== undefined) return { state: 'unreachable', events, error, checkedAt: lastGoodAt }
      return { state: 'ok', events, checkedAt: refreshedAt }
    },
  }
}
