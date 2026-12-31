import type { Deploy, Landing } from '../../shared/timeline.js'
import type { GithubReading } from '../projects/github-source.js'
import type { FetchEvents, Read, RepoEvents } from './github-events.js'
import type { Commit } from './github-history.js'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
export const TIMELINE_DAYS = 30
const KEPT_MS = TIMELINE_DAYS * DAY_MS
const MIN_GAP_MS = 2 * MINUTE_MS
const URGENT_GAP_MS = 15 * 1000
const AFTER_PUSH_MS = 15 * MINUTE_MS
const SHORT_READ_MAX_AGE_MS = 23 * 60 * MINUTE_MS

export interface RepoPush {
  name: string
  fullName: string
  pushedAt: string | null
}

export type RepoListing =
  | { state: 'loading' }
  | { state: 'ok'; repos: readonly RepoPush[] }
  | { state: 'unreachable'; error: string; repos: readonly RepoPush[] | null }

export function repoListing(reading: GithubReading): RepoListing {
  if (reading.state === 'loading') return reading
  if (reading.state === 'ok') return { state: 'ok', repos: reading.value.repos }
  return { state: 'unreachable', error: reading.error, repos: reading.value?.repos ?? null }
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
  repos: () => RepoListing
  watched: () => ReadonlySet<string>
  fetchEvents: FetchEvents
  now: () => number
}

interface CacheEntry {
  events: RepoEvents
  fetchedAt: number | null
  attemptedAt: number
  error: string | null
}

const NO_REPO_EVENTS: RepoEvents = {
  landings: [],
  deploys: [],
  commits: [],
  pending: [],
  passed: [],
  failed: [],
}

const newestFirst = (a: { at: string }, b: { at: string }): number => b.at.localeCompare(a.at)

function mergeBy<T extends { at: string }>(
  key: (event: T) => string,
  kept: readonly T[],
  fresh: readonly T[]
): T[] {
  const byKey = new Map(kept.map((event) => [key(event), event]))
  for (const event of fresh) byKey.set(key(event), event)
  return [...byKey.values()].sort(newestFirst)
}

const byId = (event: Landing | Deploy): string => event.id
const bySha = (commit: Commit): string => commit.sha

function within<T extends { at: string }>(events: readonly T[], since: number): T[] {
  return events.filter((event) => Date.parse(event.at) >= since)
}

function trimEvents(events: RepoEvents, since: number): RepoEvents {
  const deploys = within(events.deploys, since)
  const held = new Set(events.commits.map((commit) => commit.sha))
  const pending = events.pending.filter((sha) => held.has(sha))
  const pointedAt = new Set([...deploys.map((deploy) => deploy.sha), ...pending])
  const commits = events.commits.filter(
    (commit) => Date.parse(commit.at) >= since || pointedAt.has(commit.sha)
  )
  const kept = new Set(commits.map((commit) => commit.sha))
  return {
    landings: within(events.landings, since),
    deploys,
    commits,
    pending,
    passed: events.passed.filter((sha) => kept.has(sha)),
    failed: events.failed.filter((sha) => kept.has(sha)),
  }
}

function hasRunInFlight(events: RepoEvents): boolean {
  return events.pending.length > 0 || events.deploys.some((deploy) => deploy.result === 'running')
}

function isDue(
  entry: CacheEntry | undefined,
  pushedAt: number,
  now: number,
  watched: boolean
): boolean {
  if (entry === undefined) return true
  const urgent = watched || hasRunInFlight(entry.events)
  if (now - entry.attemptedAt < (urgent ? URGENT_GAP_MS : MIN_GAP_MS)) return false
  if (entry.error !== null || entry.fetchedAt === null || pushedAt > entry.fetchedAt) return true
  return urgent || now - pushedAt < AFTER_PUSH_MS
}

function readOf(entry: CacheEntry | undefined, now: number): Read {
  const fetchedAt = entry?.fetchedAt ?? null
  return fetchedAt === null || now - fetchedAt >= SHORT_READ_MAX_AGE_MS ? 'full' : 'recent'
}

function keepUnread(kept: readonly string[], fresh: readonly string[], read: RepoEvents): string[] {
  const reread = new Set(read.commits.map((commit) => commit.sha))
  return [...new Set([...fresh, ...kept.filter((sha) => !reread.has(sha))])]
}

function coversCache(kept: RepoEvents, fresh: readonly Commit[]): boolean {
  const read = new Set(fresh.map((commit) => commit.sha))
  const reachesCached = kept.commits.length === 0 || kept.commits.some((c) => read.has(c.sha))
  const running = kept.deploys.filter((deploy) => deploy.result === 'running')
  const unfinished = [...running.map((deploy) => deploy.sha), ...kept.pending]
  return reachesCached && unfinished.every((sha) => read.has(sha))
}

function replaceRead(kept: readonly Deploy[], fresh: RepoEvents): Deploy[] {
  const read = new Set(fresh.commits.map((commit) => commit.sha))
  const unread = kept.filter((deploy) => !read.has(deploy.sha))
  return mergeBy(byId, unread, fresh.deploys)
}

function mergeRead(kept: RepoEvents, fresh: RepoEvents, read: Read): RepoEvents {
  const landings = mergeBy(byId, kept.landings, fresh.landings)
  if (read === 'full') {
    return {
      landings,
      deploys: mergeBy(byId, [], fresh.deploys),
      commits: mergeBy(bySha, [], fresh.commits),
      pending: fresh.pending,
      passed: fresh.passed,
      failed: fresh.failed,
    }
  }
  return {
    landings,
    deploys: replaceRead(kept.deploys, fresh),
    commits: mergeBy(bySha, kept.commits, fresh.commits),
    pending: keepUnread(kept.pending, fresh.pending, fresh),
    passed: keepUnread(kept.passed, fresh.passed, fresh),
    failed: keepUnread(kept.failed, fresh.failed, fresh),
  }
}

export function createTimelineSource({
  repos,
  watched,
  fetchEvents,
  now,
}: TimelineSourceOptions): TimelineSource {
  const cache = new Map<string, CacheEntry>()
  let refreshedAt: number | null = null
  let lastGoodAt: number | null = null
  let listError: string | null = null
  let refreshing = false

  async function fetchRepo(repo: RepoPush, at: number): Promise<void> {
    const entry = cache.get(repo.name)
    const kept = entry?.events ?? NO_REPO_EVENTS
    const read = readOf(entry, at)
    try {
      const fresh = await fetchEvents(repo.fullName, read, at)
      const complete = read === 'full' || coversCache(kept, fresh.commits)
      cache.set(repo.name, {
        events: mergeRead(kept, fresh, read),
        fetchedAt: complete ? at : null,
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

  function forgetOld(eligible: ReadonlySet<string>, at: number): void {
    for (const [name, entry] of cache) {
      cache.set(name, {
        ...entry,
        events: trimEvents(entry.events, at - KEPT_MS),
        error: eligible.has(name) ? entry.error : null,
      })
    }
  }

  async function refreshDue(list: readonly RepoPush[]): Promise<void> {
    const at = now()
    const eligible = list.flatMap((repo) => {
      const pushedAt = repo.pushedAt === null ? null : Date.parse(repo.pushedAt)
      return pushedAt === null || at - pushedAt > KEPT_MS ? [] : [{ repo, pushedAt }]
    })
    forgetOld(new Set(eligible.map(({ repo }) => repo.name)), at)
    const watching = watched()
    for (const { repo, pushedAt } of eligible) {
      if (isDue(cache.get(repo.name), pushedAt, at, watching.has(repo.name))) {
        await fetchRepo(repo, at)
      }
    }
    refreshedAt = at
    if (errors().length === 0) lastGoodAt = at
  }

  function errors(): string[] {
    return [...cache.values()].flatMap((entry) => (entry.error === null ? [] : [entry.error]))
  }

  function trimmed(): Map<string, RepoEvents> {
    const since = now() - KEPT_MS
    return new Map([...cache].map(([name, { events }]) => [name, trimEvents(events, since)]))
  }

  return {
    async refresh() {
      const listing = repos()
      if (listing.state === 'loading' || refreshing) return
      listError = listing.state === 'unreachable' ? listing.error : null
      if (listing.repos === null) return
      refreshing = true
      try {
        await refreshDue(listing.repos)
      } finally {
        refreshing = false
      }
    },
    current() {
      const events = trimmed()
      const [error = listError] = errors()
      if (error !== null) return { state: 'unreachable', events, error, checkedAt: lastGoodAt }
      if (refreshedAt === null) return { state: 'loading', events }
      return { state: 'ok', events, checkedAt: refreshedAt }
    },
  }
}
