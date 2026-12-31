import type { AgentStatus, HerdrConnection } from './types.js'
import type { WaitingCard } from './waiting.js'

export const STAGES = ['todo', 'dev', 'test', 'review', 'done'] as const

export type Stage = (typeof STAGES)[number]

export function isStage(value: unknown): value is Stage {
  return STAGES.some((stage) => stage === value)
}

type PillTone = 'plain' | 'attention' | 'bad'

export interface Pill {
  text: string
  tone: PillTone
}

export interface WaitingFileItem {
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
  since: number
  sinceIsLowerBound: boolean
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
  stage: Stage
  repo: string | null
  pill: Pill | null
  waiting: number[]
  plans: string[]
  pulls: PullChip[]
  worker: WorkerChip | null
  ticket: string | null
  link: string | null
  date: string | null
}

export type FileSourceName = 'tasks' | 'waiting' | 'tickets' | 'waitingStore'

export type SourceState =
  | { source: FileSourceName; state: 'ok'; changedAt: number }
  | { source: 'github'; state: 'ok'; checkedAt: number }
  | { source: FileSourceName; state: 'missing'; path: string }
  | { source: FileSourceName; state: 'invalid'; error: string }
  | { source: 'github'; state: 'loading' }
  | { source: 'github'; state: 'unreachable'; error: string; checkedAt: number | null }

export interface ProjectsView {
  waiting: WaitingCard[]
  cards: ProjectCard[]
  herdr: HerdrConnection
  sources: SourceState[]
}
