import type { AgentStatus, HerdrConnection } from './types.js'

export const PROJECT_STATUSES = [
  'planned',
  'in_progress',
  'in_review',
  'merged',
  'deployed',
  'blocked',
] as const

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export interface WaitingItem {
  n: number
  text: string
  repo: string | null
  task: string | null
  pr: string | null
  plan: string | null
  since: string | null
}

export interface WorkerChip {
  address: string
  name: string | null
  status: AgentStatus
}

export type CodexState = 'waiting' | 'approved' | 'commented'
export type CiState = 'passing' | 'failing' | 'pending'
export type DeployState = 'none' | 'running' | 'success' | 'failed'

export interface PullChip {
  url: string
  number: number
  state: 'open' | 'merged' | null
  draft: boolean
  codex: CodexState | null
  ci: CiState | null
  deploy: DeployState | null
}

export interface ProjectCard {
  id: string
  title: string
  status: ProjectStatus
  reason: string | null
  waiting: number[]
  plans: string[]
  pulls: PullChip[]
  worker: WorkerChip | null
  date: string | null
}

export interface Lane {
  repo: string | null
  cards: ProjectCard[]
}

export type FileSourceName = 'tasks' | 'waiting'

export type SourceState =
  | { source: FileSourceName | 'github'; state: 'ok'; checkedAt: number }
  | { source: FileSourceName; state: 'missing'; path: string }
  | { source: FileSourceName; state: 'invalid'; error: string }
  | { source: 'github'; state: 'loading' }
  | { source: 'github'; state: 'unreachable'; error: string; checkedAt: number | null }

export interface ProjectsView {
  waiting: WaitingItem[]
  lanes: Lane[]
  quiet: string[]
  herdr: HerdrConnection
  sources: SourceState[]
}
