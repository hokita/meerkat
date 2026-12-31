import type { PullChip, SourceState, Stage, WorkerChip } from '../shared/projects'
import type { AgentStatus } from '../shared/types'
import { formatElapsed } from './elapsed'

const STAGE_LABELS: Record<Stage, string> = {
  todo: 'To do',
  dev: 'In development',
  test: 'Test',
  review: 'Review',
  done: 'Done',
}

const CODEX_LABELS = {
  waiting: 'waiting for Codex',
  approved: 'Codex approved',
  commented: 'Codex comments',
} as const

const DEPLOY_LABELS = {
  success: 'deployed',
  running: 'deploying',
  failed: 'deploy failed',
  none: 'merged',
} as const

const FILE_NAMES = {
  tasks: 'TASKS.md',
  waiting: 'WAITING.json',
  tickets: 'tickets.json',
  waitingStore: 'waiting-items.json',
} as const
const KEPT = {
  tasks: 'tasks',
  waiting: 'list',
  tickets: 'tickets',
  waitingStore: 'waiting items',
} as const

export function stageLabel(stage: Stage): string {
  return STAGE_LABELS[stage]
}

function pullDetail(pull: PullChip): string | null {
  if (pull.state === 'merged') return DEPLOY_LABELS[pull.deploy ?? 'none']
  if (pull.state === null) return null
  if (pull.draft) return 'draft'
  if (pull.ci === 'failing') return 'CI failing'
  return pull.codex === null ? null : CODEX_LABELS[pull.codex]
}

export function pullLabel(pull: PullChip): string {
  const detail = pullDetail(pull)
  return detail === null ? `#${pull.number}` : `#${pull.number} ${detail}`
}

export function pullNeedsAttention(pull: PullChip): boolean {
  return pull.deploy === 'failed' || (pull.state === 'open' && pull.ci === 'failing')
}

const STATUS_WORDS: Record<AgentStatus, string> = {
  working: 'working',
  blocked: 'waiting for input',
  error: 'error',
  done: 'done',
  idle: 'idle',
  unknown: 'unknown',
}
const SINCE_ENDED: ReadonlySet<AgentStatus> = new Set(['done', 'idle'])

export function workerLabel(worker: WorkerChip, now: number): string {
  const name = `${worker.address} ${STATUS_WORDS[worker.status]}`
  if (worker.status === 'unknown') return name
  const elapsed = formatElapsed(now - worker.since, worker.sinceIsLowerBound)
  return SINCE_ENDED.has(worker.status) ? `${name} · ${elapsed} ago` : `${name} · ${elapsed}`
}

export function sourceProblem(source: SourceState, clock: (ms: number) => string): string | null {
  if (source.state === 'ok' || source.state === 'loading') return null
  if (source.state === 'unreachable') {
    const base = `GitHub not reachable (${source.error})`
    return source.checkedAt === null
      ? base
      : `${base} — showing data from ${clock(source.checkedAt)}`
  }
  if (source.state === 'missing') {
    return source.source === 'tasks'
      ? `TASKS.md not found at ${source.path}`
      : `No waiting list file at ${source.path}`
  }
  const problem = `${FILE_NAMES[source.source]} is not valid (${source.error}) — showing the last good ${KEPT[source.source]}`
  return source.source === 'tickets' ? `${problem}; moves are off until it is fixed` : problem
}
