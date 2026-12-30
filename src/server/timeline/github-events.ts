import { LANDING_KINDS, type Landing, type LandingKind } from '../../shared/timeline.js'
import type { ParseResult } from '../projects/waiting.js'
import { HISTORY_QUERY, parseHistoryPages, type RepoHistory } from './github-history.js'
import { gh, id, list, pages, parsed, record, text, valueOf } from './github-json.js'

export interface RepoEvents extends RepoHistory {
  landings: Landing[]
}

export type FetchEvents = (fullName: string, since: number, now: number) => Promise<RepoEvents>

const DAY_MS = 24 * 60 * 60 * 1000
const ACTIVITY_PERIODS = [
  { name: 'day', days: 1 },
  { name: 'week', days: 7 },
  { name: 'month', days: 30 },
] as const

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

function activityPeriod(since: number, now: number): string {
  const period = ACTIVITY_PERIODS.find(({ days }) => now - since <= days * DAY_MS)
  return (period ?? ACTIVITY_PERIODS[ACTIVITY_PERIODS.length - 1]).name
}

function historyArgs(fullName: string, since: number): string[] {
  const [owner = '', name = ''] = fullName.split('/')
  return [
    'api',
    'graphql',
    '--paginate',
    '--slurp',
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '-f',
    `since=${new Date(since).toISOString()}`,
    '-f',
    `query=${HISTORY_QUERY}`,
  ]
}

export function createGhEvents(command: string): FetchEvents {
  return async (fullName, since, now) => {
    const activity = await gh(command, [
      'api',
      '--paginate',
      '--slurp',
      `repos/${fullName}/activity?ref=refs/heads/main&time_period=${activityPeriod(since, now)}&per_page=100`,
    ])
    const history = await gh(command, historyArgs(fullName, since))
    return {
      landings: valueOf(parseActivityPages(activity, fullName)),
      ...valueOf(parseHistoryPages(history)),
    }
  }
}
