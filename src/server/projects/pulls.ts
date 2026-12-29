import type { ProjectStatus, PullChip } from '../../shared/projects.js'
import type { GithubPull } from './github-parse.js'

const RECENT_MS = 7 * 24 * 60 * 60 * 1000
const PULL_NUMBER = /\/pull\/(\d+)$/

export interface PullsVerdict {
  status: ProjectStatus
  reason: string | null
}

export function pullChip(url: string, pull: GithubPull | undefined): PullChip {
  return {
    url,
    number: pull?.number ?? Number(PULL_NUMBER.exec(url)?.[1] ?? 0),
    state: pull?.state ?? null,
    draft: pull?.draft ?? false,
    codex: pull?.codex ?? null,
    ci: pull?.ci ?? null,
    deploy: pull?.deploy ?? null,
  }
}

export function isRecent(pull: GithubPull, now: number): boolean {
  if (pull.state === 'open') return true
  return pull.mergedAt !== null && now - Date.parse(pull.mergedAt) <= RECENT_MS
}

export function failedDeploy(pulls: readonly GithubPull[]): PullsVerdict | null {
  return pulls.some((pull) => pull.deploy === 'failed')
    ? { status: 'blocked', reason: 'deploy failed' }
    : null
}

export function openOrShipped(
  pulls: readonly GithubPull[],
  finished: boolean,
  linked: number
): PullsVerdict | null {
  if (pulls.some((pull) => pull.state === 'open')) return { status: 'in_review', reason: null }
  if (!finished || pulls.length === 0) return null
  if (pulls.length < linked) return { status: 'in_review', reason: 'not every pull checked' }
  if (pulls.some((pull) => pull.deploy === 'running'))
    return { status: 'merged', reason: 'deploying' }
  if (pulls.some((pull) => pull.deploy === 'success')) return { status: 'deployed', reason: null }
  return { status: 'merged', reason: 'no deploy' }
}
