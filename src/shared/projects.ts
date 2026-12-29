import type { AgentStatus } from './types.js'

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

export interface PullChip {
  url: string
  number: number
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

export type SourceName = 'tasks' | 'waiting'

export type SourceState =
  | { source: SourceName; state: 'ok'; checkedAt: number }
  | { source: SourceName; state: 'missing'; path: string }
  | { source: SourceName; state: 'invalid'; error: string }

export interface ProjectsView {
  waiting: WaitingItem[]
  lanes: Lane[]
  sources: SourceState[]
}
