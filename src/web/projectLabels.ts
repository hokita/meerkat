import type { ProjectStatus, PullChip, SourceState, WorkerChip } from '../shared/projects'

const STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  in_review: 'In review',
  merged: 'Merged',
  deployed: 'Deployed',
  blocked: 'Blocked',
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

const FILE_NAMES = { tasks: 'TASKS.md', waiting: 'WAITING.json' } as const

export function statusLabel(status: ProjectStatus): string {
  return STATUS_LABELS[status]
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

export function workerLabel(worker: WorkerChip): string {
  return `${worker.address} ${worker.status}`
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
  const name = FILE_NAMES[source.source]
  const kept = source.source === 'tasks' ? 'tasks' : 'list'
  return `${name} is not valid (${source.error}) — showing the last good ${kept}`
}
