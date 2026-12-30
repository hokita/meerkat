import type { SourceState } from './projects.js'
import type { DeployResult } from './timeline.js'

export interface ShippedCommit {
  sha: string
  subject: string
  at: string
  url: string
}

export const DEPLOY_GAPS = ['none', 'no-earlier-deploy', 'missing-commits'] as const
export type DeployGap = (typeof DEPLOY_GAPS)[number]

export interface DeployEntry {
  id: string
  repo: string
  target: string
  at: string
  result: DeployResult
  url: string
  commits: ShippedCommit[]
  gap: DeployGap
}

export interface DeploysView {
  deploys: DeployEntry[]
  sources: SourceState[]
}
