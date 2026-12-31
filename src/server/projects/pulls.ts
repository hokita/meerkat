import type { PullChip } from '../../shared/projects.js'
import type { GithubPull } from './github-parse.js'
import type { Placement } from './stages.js'

const RECENT_MS = 7 * 24 * 60 * 60 * 1000
const PULL_NUMBER = /\/pull\/(\d+)$/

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

export function unfinishedPulls(pulls: readonly GithubPull[]): Placement | null {
  if (pulls.some((pull) => pull.deploy === 'failed')) {
    return { stage: 'test', pill: { text: 'deploy failed', tone: 'bad' } }
  }
  if (pulls.some((pull) => pull.state === 'open')) return { stage: 'review', pill: null }
  if (pulls.some((pull) => pull.deploy === 'running')) {
    return { stage: 'test', pill: { text: 'deploying', tone: 'plain' } }
  }
  return null
}

export function pullPlacement(pull: GithubPull): Placement {
  return unfinishedPulls([pull]) ?? { stage: 'done', pill: null }
}
