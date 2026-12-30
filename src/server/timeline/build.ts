import type { TaskMark, TimelineLane } from '../../shared/timeline.js'
import type { TaskRow } from '../projects/tasks.js'
import type { RepoEvents } from './github-events.js'
import { TIMELINE_DAYS } from './source.js'

export interface TimelineInput {
  tasks: readonly TaskRow[]
  events: ReadonlyMap<string, RepoEvents>
  now: number
}

export interface BuiltTimeline {
  since: string
  lanes: TimelineLane[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const OPEN_TASK = new Set(['running', 'blocked', 'waiting for user', 'queued', 'planned'])
const TASK_DATE = /^\d{4}-\d{2}-\d{2}$/

function taskMark(row: TaskRow): TaskMark {
  return { date: row.date, title: row.task, status: row.status, open: OPEN_TASK.has(row.status) }
}

function isShown(mark: TaskMark, sinceDate: string): boolean {
  return TASK_DATE.test(mark.date) && (mark.open || mark.date >= sinceDate)
}

function latest(lane: TimelineLane): string {
  const times = [
    ...lane.landings.map((landing) => landing.at),
    ...lane.deploys.map((deploy) => deploy.at),
    ...lane.tasks.map((mark) => mark.date),
  ]
  return times.reduce((max, time) => (time > max ? time : max), '')
}

function compareLanes(a: TimelineLane, b: TimelineLane): number {
  const general = (lane: TimelineLane): number => (lane.repo === null ? 1 : 0)
  return (
    general(a) - general(b) ||
    latest(b).localeCompare(latest(a)) ||
    (a.repo ?? '').localeCompare(b.repo ?? '')
  )
}

export function buildTimeline({ tasks, events, now }: TimelineInput): BuiltTimeline {
  const since = new Date(now - TIMELINE_DAYS * DAY_MS).toISOString()
  const lanes = new Map<string | null, TimelineLane>()
  const laneOf = (repo: string | null): TimelineLane => {
    const lane = lanes.get(repo) ?? { repo, landings: [], deploys: [], tasks: [] }
    lanes.set(repo, lane)
    return lane
  }
  for (const [repo, { landings, deploys }] of events) {
    if (landings.length === 0 && deploys.length === 0) continue
    const lane = laneOf(repo)
    lane.landings = [...landings]
    lane.deploys = [...deploys]
  }
  for (const row of tasks) {
    const mark = taskMark(row)
    if (!isShown(mark, since.slice(0, 10))) continue
    const repos = row.repos.length > 0 ? row.repos : [null]
    for (const repo of repos) laneOf(repo).tasks.push(mark)
  }
  return { since, lanes: [...lanes.values()].sort(compareLanes) }
}
