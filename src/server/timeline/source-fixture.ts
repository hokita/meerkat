import type { Deploy, Landing } from '../../shared/timeline.js'
import type { Read, RepoEvents } from './github-events.js'
import type { Commit } from './github-history.js'
import { createTimelineSource, type RepoListing, type RepoPush } from './source.js'

export const MINUTE = 60 * 1000
export const DAY = 24 * 60 * MINUTE
export const START = Date.parse('2026-12-30T12:00:00Z')

export function landing(id: string, at: number): Landing {
  return { id, at: new Date(at).toISOString(), sha: id, kind: 'push', url: `u/${id}` }
}

export function deploy(id: string, at: number, result: Deploy['result'] = 'success'): Deploy {
  return { id, at: new Date(at).toISOString(), workflow: 'Deploy', result, url: `r/${id}`, sha: id }
}

export function commit(sha: string, at: number): Commit {
  return { sha, parents: [], subject: sha, at: new Date(at).toISOString(), url: `c/${sha}` }
}

export const NO_EVENTS: RepoEvents = {
  landings: [],
  deploys: [],
  commits: [],
  pending: [],
  passed: [],
  failed: [],
}

export function repo(name: string, pushedAt: number | null): RepoPush {
  return {
    name,
    fullName: `hokita/${name}`,
    pushedAt: pushedAt === null ? null : new Date(pushedAt).toISOString(),
  }
}

export function setup(initial: RepoPush[] | null) {
  let now = START
  let repos: RepoListing = initial === null ? { state: 'loading' } : { state: 'ok', repos: initial }
  const calls: [string, Read][] = []
  const answers = new Map<string, RepoEvents | Error>()
  let watched: ReadonlySet<string> = new Set()
  const source = createTimelineSource({
    repos: () => repos,
    watched: () => watched,
    now: () => now,
    fetchEvents: async (fullName, read) => {
      calls.push([fullName, read])
      const answer = answers.get(fullName) ?? NO_EVENTS
      if (answer instanceof Error) throw answer
      return answer
    },
  })
  return {
    source,
    calls,
    answer: (fullName: string, events: Partial<RepoEvents> | Error) =>
      answers.set(fullName, events instanceof Error ? events : { ...NO_EVENTS, ...events }),
    advance: (ms: number) => {
      now += ms
    },
    watch: (names: string[]) => {
      watched = new Set(names)
    },
    setRepos: (next: RepoPush[]) => {
      repos = { state: 'ok', repos: next }
    },
    failRepos: (error: string) => {
      repos = { state: 'unreachable', error, repos: null }
    },
    eventsOf: (name: string) => {
      const reading = source.current()
      return reading.events.get(name)
    },
  }
}
