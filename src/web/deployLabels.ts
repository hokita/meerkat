import type { DeployEntry } from '../shared/deploys'
import type { DeployResult } from '../shared/timeline'
import type { Range } from './timelineFilters'
import { clockTime, DEPLOY_WORDS, plural, RANGE_PHRASES, shortDate } from './timelineLabels'

const RESULT_LABELS: Record<DeployResult, string> = {
  success: 'Succeeded',
  failed: 'Failed, not live',
  running: 'Running',
}

export function resultLabel(result: DeployResult): string {
  return RESULT_LABELS[result]
}

export function deployName(deploy: DeployEntry): string {
  return `${deploy.repo} ${deploy.target} at ${clockTime(deploy.at)}, ${DEPLOY_WORDS[deploy.result]}`
}

export function deploysHeading(count: number, failed: number, range: Range): string {
  const base = `${plural(count, 'deploy')} ${RANGE_PHRASES[range]}`
  return failed > 0 ? `${base}, ${failed} failed` : base
}

export function noDeploysText(range: Range, repo: string | null): string {
  const base = `No deploys ${RANGE_PHRASES[range]}`
  return repo === null ? base : `${base} for ${repo}`
}

export function gapNote(deploy: DeployEntry): string | null {
  if (deploy.gap === 'no-earlier-deploy') {
    return `Earlier commits not listed: no earlier deploy of ${deploy.target} in the last 30 days.`
  }
  if (deploy.gap === 'missing-commits') {
    return 'Some commits are not listed: they are older than 30 days or no longer on main.'
  }
  return deploy.commits.length === 0 ? 'No new commits since the last deploy' : null
}

function localDay(iso: string): string {
  return new Date(iso).toDateString()
}

export function commitTime(commitAt: string, deployAt: string): string {
  return localDay(commitAt) === localDay(deployAt)
    ? clockTime(commitAt)
    : shortDate(Date.parse(commitAt))
}

export function moreCommitsLabel(hidden: number, open: boolean): string {
  return open ? 'Show fewer commits' : `Show ${plural(hidden, 'more commit')}`
}
