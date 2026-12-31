import { LANDING_KINDS, type Landing, type LandingKind } from '../../shared/timeline.js'
import type { ParseResult } from '../projects/waiting.js'
import { HISTORY_QUERY, parseHistoryPages, type RepoHistory } from './github-history.js'
import { gh, id, list, pages, parsed, record, text, valueOf } from './github-json.js'

export interface RepoEvents extends RepoHistory {
  landings: Landing[]
}

export type Read = 'full' | 'recent'

export type FetchEvents = (fullName: string, read: Read, now: number) => Promise<RepoEvents>

const DAY_MS = 24 * 60 * 60 * 1000
const FULL_READ_MS = 30 * DAY_MS
const ACTIVITY_PERIODS: Record<Read, string> = { full: 'month', recent: 'day' }

function isLandingKind(kind: unknown): kind is LandingKind {
  return LANDING_KINDS.some((known) => known === kind)
}

function landingsOf(body: string, fullName: string): Landing[] {
  return pages(body, 'activity pages').flatMap((page) =>
    list(page, 'activity page entries').flatMap((entry: unknown): Landing[] => {
      const activity = record(entry, 'activity')
      const kind = activity.activity_type
      if (!isLandingKind(kind)) {
        text(kind, 'activity.activity_type')
        return []
      }
      const sha = text(activity.after, 'activity.after')
      return [
        {
          id: id(activity.id, 'activity.id'),
          at: text(activity.timestamp, 'activity.timestamp'),
          sha,
          kind,
          url: `https://github.com/${fullName}/commit/${sha}`,
        },
      ]
    })
  )
}

export function parseActivityPages(body: string, fullName: string): ParseResult<Landing[]> {
  return parsed(() => landingsOf(body, fullName))
}

function historyArgs(fullName: string, read: Read, now: number): string[] {
  const [owner = '', name = ''] = fullName.split('/')
  const repo = ['-f', `owner=${owner}`, '-f', `name=${name}`]
  const query = ['-f', `query=${HISTORY_QUERY}`]
  if (read === 'recent') return ['api', 'graphql', ...repo, ...query]
  const since = ['-f', `since=${new Date(now - FULL_READ_MS).toISOString()}`]
  return ['api', 'graphql', '--paginate', '--slurp', ...repo, ...since, ...query]
}

function asPages(body: string, read: Read): string {
  return read === 'recent' ? `[${body}]` : body
}

function unionBy<T>(key: (item: T) => string, first: readonly T[], second: readonly T[]): T[] {
  const byKey = new Map(first.map((item) => [key(item), item]))
  for (const item of second) if (!byKey.has(key(item))) byKey.set(key(item), item)
  return [...byKey.values()]
}

function mergeHistories(windowed: RepoHistory, newest: RepoHistory): RepoHistory {
  return {
    commits: unionBy((commit) => commit.sha, windowed.commits, newest.commits),
    deploys: unionBy((deploy) => deploy.id, windowed.deploys, newest.deploys),
    pending: [...new Set([...windowed.pending, ...newest.pending])],
    passed: [...new Set([...windowed.passed, ...newest.passed])],
    failed: [...new Set([...windowed.failed, ...newest.failed])],
  }
}

async function readHistory(
  command: string,
  fullName: string,
  read: Read,
  now: number
): Promise<RepoHistory> {
  const fetchPart = async (part: Read): Promise<RepoHistory> =>
    valueOf(parseHistoryPages(asPages(await gh(command, historyArgs(fullName, part, now)), part)))
  if (read === 'recent') return fetchPart('recent')
  const windowed = await fetchPart('full')
  return mergeHistories(windowed, await fetchPart('recent'))
}

export function createGhEvents(command: string): FetchEvents {
  return async (fullName, read, now) => {
    const activity = await gh(command, [
      'api',
      '--paginate',
      '--slurp',
      `repos/${fullName}/activity?ref=refs/heads/main&time_period=${ACTIVITY_PERIODS[read]}&per_page=100`,
    ])
    const landings = valueOf(parseActivityPages(activity, fullName))
    return { landings, ...(await readHistory(command, fullName, read, now)) }
  }
}
