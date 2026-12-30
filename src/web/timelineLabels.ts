import type { Deploy, LandingKind } from '../shared/timeline'
import type { Bin, DeployMark } from './timelineBins'
import type { Range } from './timelineFilters'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const AXIS_STEP: Record<Range, number> = { today: 3, '7d': 1, '30d': 5 }

export const RANGE_LABELS: Record<Range, string> = {
  today: 'Today',
  '7d': '7 days',
  '30d': '30 days',
}

export const RANGE_PHRASES: Record<Range, string> = {
  today: 'today',
  '7d': 'in 7 days',
  '30d': 'in 30 days',
}

const LANDING_LABELS: Record<LandingKind, string> = {
  push: 'Push',
  force_push: 'Force push',
  merge: 'Merge',
  pr_merge: 'PR merge',
}

export const DEPLOY_WORDS: Record<Deploy['result'], string> = {
  success: 'succeeded',
  failed: 'failed',
  running: 'running',
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

export function clockTime(iso: string): string {
  const date = new Date(iso)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function shortDate(ms: number): string {
  const date = new Date(ms)
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`
}

export function dayName(ms: number): string {
  return `${WEEKDAYS[new Date(ms).getDay()]} ${shortDate(ms)}`
}

export function binName(bin: Bin): string {
  if (bin.hour !== null) return `${pad(bin.hour)}:00–${pad(bin.hour + 1)}:00`
  return dayName(bin.start)
}

export function axisLabel(bin: Bin, index: number, range: Range): string {
  if (index % AXIS_STEP[range] !== 0) return ''
  if (bin.hour !== null) return pad(bin.hour)
  const date = new Date(bin.start)
  return range === '7d' ? `${WEEKDAYS[date.getDay()]} ${date.getDate()}` : String(date.getDate())
}

export function landingLabel(kind: LandingKind): string {
  return LANDING_LABELS[kind]
}

export function deployLabel(deploy: Deploy): string {
  return `${deploy.workflow} ${DEPLOY_WORDS[deploy.result]}`
}

export function taskStatusLabel(status: string): string {
  return status === 'waiting for user' ? 'waiting for you' : status
}

interface CellCounts {
  landings: number
  deploys: number
  mark: DeployMark
  finished: number
}

export function cellLabel(lane: string, bin: Bin, counts: CellCounts): string {
  const parts = [
    counts.landings > 0 ? plural(counts.landings, 'landing') : '',
    counts.deploys > 0 ? plural(counts.deploys, 'deploy') : '',
    counts.mark === 'failed' ? 'a deploy failed' : '',
    counts.mark === 'running' ? 'a deploy running' : '',
    counts.finished > 0 ? `${plural(counts.finished, 'task')} finished` : '',
  ].filter((part) => part !== '')
  return `${lane}, ${binName(bin)}: ${parts.length > 0 ? parts.join(', ') : 'nothing'}`
}

export function summaryHeading(
  landings: number,
  deploys: number,
  failed: number,
  range: Range
): string {
  const base = `${plural(landings, 'landing')} and ${plural(deploys, 'deploy')} ${RANGE_PHRASES[range]}`
  return failed > 0 ? `${base}, ${plural(failed, 'deploy')} failed` : base
}

export function emptyText(range: Range): string {
  return `Nothing landed, deployed or logged ${RANGE_PHRASES[range]}`
}
