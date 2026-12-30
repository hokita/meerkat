import type { SourceState } from './projects.js'

export const LANDING_KINDS = ['push', 'force_push', 'merge', 'pr_merge'] as const
export type LandingKind = (typeof LANDING_KINDS)[number]

export const DEPLOY_RESULTS = ['success', 'failed', 'running'] as const
export type DeployResult = (typeof DEPLOY_RESULTS)[number]

export interface Landing {
  id: string
  at: string
  sha: string
  kind: LandingKind
  url: string
}

export interface Deploy {
  id: string
  at: string
  workflow: string
  result: DeployResult
  url: string
  sha: string
}

export interface TaskMark {
  date: string
  title: string
  status: string
  open: boolean
}

export interface TimelineLane {
  repo: string | null
  landings: Landing[]
  deploys: Deploy[]
  tasks: TaskMark[]
}

export interface TimelineView {
  since: string
  lanes: TimelineLane[]
  sources: SourceState[]
}
