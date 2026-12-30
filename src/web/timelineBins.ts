import type { Deploy, Landing, TaskMark, TimelineLane } from '../shared/timeline'
import type { Range } from './timelineFilters'

export interface Bin {
  start: number
  end: number
  day: string
  hour: number | null
}

export type DeployMark = 'none' | 'success' | 'failed' | 'running'

interface Span {
  task: TaskMark
  from: number
  to: number
}

export interface LaneBins {
  landings: number[]
  deploys: DeployMark[]
  deployCounts: number[]
  failedDeploys: number
  finished: number[]
  spans: Span[]
}

export interface BinEvents {
  landings: Landing[]
  deploys: Deploy[]
  tasks: TaskMark[]
}

const HOURS_IN_DAY = 24
const RANGE_DAYS: Record<Exclude<Range, 'today'>, number> = { '7d': 7, '30d': 30 }

const pad = (n: number): string => String(n).padStart(2, '0')

export function localDay(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function hourBins(now: number): Bin[] {
  const today = new Date(now)
  const hour = (h: number): number =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate(), h).getTime()
  return Array.from({ length: HOURS_IN_DAY }, (_, h) => ({
    start: hour(h),
    end: hour(h + 1),
    day: localDay(now),
    hour: h,
  }))
}

function dayBins(days: number, now: number): Bin[] {
  const today = new Date(now)
  const day = (offset: number): number =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime()
  return Array.from({ length: days }, (_, i) => {
    const offset = i - days + 1
    return { start: day(offset), end: day(offset + 1), day: localDay(day(offset)), hour: null }
  })
}

export function binsFor(range: Range, now: number): Bin[] {
  return range === 'today' ? hourBins(now) : dayBins(RANGE_DAYS[range], now)
}

function binIndex(bins: readonly Bin[], ms: number): number {
  return bins.findIndex((bin) => ms >= bin.start && ms < bin.end)
}

function countBy<T>(
  bins: readonly Bin[],
  items: readonly T[],
  place: (item: T) => number
): number[] {
  const counts = bins.map(() => 0)
  for (const item of items) {
    const index = place(item)
    if (index >= 0) counts[index] = (counts[index] ?? 0) + 1
  }
  return counts
}

function deployMark(deploys: readonly Deploy[]): DeployMark {
  if (deploys.some((deploy) => deploy.result === 'failed')) return 'failed'
  if (deploys.some((deploy) => deploy.result === 'running')) return 'running'
  return deploys.length > 0 ? 'success' : 'none'
}

function inBin<T extends { at: string }>(items: readonly T[], bin: Bin): T[] {
  return items
    .filter((item) => {
      const ms = Date.parse(item.at)
      return ms >= bin.start && ms < bin.end
    })
    .sort((a, b) => b.at.localeCompare(a.at))
}

function openSpans(tasks: readonly TaskMark[], bins: readonly Bin[], now: number): Span[] {
  const nowIndex = binIndex(bins, now)
  const to = nowIndex >= 0 ? nowIndex : bins.length - 1
  return tasks.flatMap((task) => {
    if (!task.open) return []
    const from = bins.findIndex((bin) => bin.day >= task.date)
    return from < 0 || from > to ? [] : [{ task, from, to }]
  })
}

export function laneBins(lane: TimelineLane, bins: readonly Bin[], now: number): LaneBins {
  const daily = bins.every((bin) => bin.hour === null)
  const finished = lane.tasks.filter((task) => !task.open && daily)
  return {
    landings: countBy(bins, lane.landings, (landing) => binIndex(bins, Date.parse(landing.at))),
    deploys: bins.map((bin) => deployMark(inBin(lane.deploys, bin))),
    deployCounts: countBy(bins, lane.deploys, (deploy) => binIndex(bins, Date.parse(deploy.at))),
    failedDeploys: lane.deploys.filter(
      (deploy) => deploy.result === 'failed' && binIndex(bins, Date.parse(deploy.at)) >= 0
    ).length,
    finished: countBy(bins, finished, (task) => bins.findIndex((bin) => bin.day === task.date)),
    spans: openSpans(lane.tasks, bins, now),
  }
}

export function eventsIn(lane: TimelineLane, bin: Bin): BinEvents {
  const open = lane.tasks.filter((task) => task.open && task.date <= bin.day)
  const finished = lane.tasks.filter((task) => !task.open && task.date === bin.day)
  return {
    landings: inBin(lane.landings, bin),
    deploys: inBin(lane.deploys, bin),
    tasks: [...open, ...finished],
  }
}
