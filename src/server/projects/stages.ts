import type { Pill, Stage } from '../../shared/projects.js'
import type { AgentStatus } from '../../shared/types.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { Activity } from './processes.js'

export type ShaCi =
  'unseen' | 'running' | 'deploying' | 'failed' | 'deploy_failed' | 'deployed' | 'passed'

export interface WorkerSignals {
  ci: ShaCi | null
  label: Stage | null
  activity: Activity | null
  kept: boolean
  linkedWaiting: boolean
  status: AgentStatus
}

export interface Placement {
  stage: Stage
  pill: Pill | null
}

const plain = (text: string): Pill => ({ text, tone: 'plain' })
const attention = (text: string): Pill => ({ text, tone: 'attention' })
const bad = (text: string): Pill => ({ text, tone: 'bad' })

const CI_PLACEMENTS: Record<ShaCi, Placement> = {
  unseen: { stage: 'test', pill: plain('waiting for CI') },
  running: { stage: 'test', pill: plain('CI running') },
  deploying: { stage: 'test', pill: plain('deploying') },
  failed: { stage: 'test', pill: bad('CI failed') },
  deploy_failed: { stage: 'test', pill: bad('deploy failed') },
  deployed: { stage: 'done', pill: plain('deployed') },
  passed: { stage: 'done', pill: plain('no deploy') },
}

export const WATCHED_CI: ReadonlySet<ShaCi> = new Set([
  'unseen',
  'running',
  'deploying',
  'failed',
  'deploy_failed',
])

export function shaCi(events: RepoEvents | undefined, sha: string): ShaCi {
  if (events === undefined) return 'unseen'
  const deploys = events.deploys.filter((deploy) => deploy.sha === sha)
  if (deploys.some((deploy) => deploy.result === 'failed')) return 'deploy_failed'
  if (deploys.some((deploy) => deploy.result === 'running')) return 'deploying'
  if (events.pending.includes(sha)) return 'running'
  if (events.failed.includes(sha)) return 'failed'
  if (deploys.length > 0) return 'deployed'
  return events.passed.includes(sha) ? 'passed' : 'unseen'
}

export function workerStage(signals: WorkerSignals): Placement {
  if (signals.ci !== null) return CI_PLACEMENTS[signals.ci]
  if (signals.label !== null) return { stage: signals.label, pill: plain('set by label') }
  if (signals.activity === 'codex') {
    return { stage: 'review', pill: plain(signals.kept ? 'Codex reviewed' : 'Codex review') }
  }
  if (signals.activity === 'checks') {
    return { stage: 'test', pill: plain(signals.kept ? 'checks ran' : 'checks running') }
  }
  if (signals.linkedWaiting) return { stage: 'review', pill: null }
  if (signals.status === 'blocked') return { stage: 'review', pill: attention('waiting for you') }
  if (signals.status === 'done') return { stage: 'review', pill: plain('worker done') }
  return { stage: 'dev', pill: null }
}
