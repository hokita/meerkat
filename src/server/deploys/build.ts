import type { DeployEntry, DeployGap, ShippedCommit } from '../../shared/deploys.js'
import type { Deploy } from '../../shared/timeline.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { Commit } from '../timeline/github-history.js'

interface Range {
  commits: Commit[]
  gap: DeployGap
}

type CommitsBySha = ReadonlyMap<string, Commit>

const oldestFirst = (a: Deploy, b: Deploy): number =>
  a.at.localeCompare(b.at) || a.id.localeCompare(b.id)
const newestFirst = (a: { at: string }, b: { at: string }): number => b.at.localeCompare(a.at)

function reachable(from: string, commits: CommitsBySha): Set<string> {
  const seen = new Set<string>()
  const stack = [from]
  for (let sha = stack.pop(); sha !== undefined; sha = stack.pop()) {
    const commit = commits.get(sha)
    if (seen.has(sha) || commit === undefined) continue
    seen.add(sha)
    stack.push(...commit.parents)
  }
  return seen
}

function rangeOf(head: string, base: string | null, commits: CommitsBySha): Range {
  const headCommit = commits.get(head)
  if (headCommit === undefined) return { commits: [], gap: 'missing-commits' }
  if (base === null) return { commits: [headCommit], gap: 'no-earlier-deploy' }
  if (!commits.has(base)) return { commits: [headCommit], gap: 'missing-commits' }
  const shipped = reachable(base, commits)
  const range: Commit[] = []
  let gap: DeployGap = 'none'
  const stack = [head]
  for (let sha = stack.pop(); sha !== undefined; sha = stack.pop()) {
    if (shipped.has(sha)) continue
    const commit = commits.get(sha)
    if (commit === undefined) {
      gap = 'missing-commits'
      continue
    }
    shipped.add(sha)
    range.push(commit)
    stack.push(...commit.parents)
  }
  return { commits: range.sort(newestFirst), gap }
}

function shippedCommit({ sha, subject, at, url }: Commit): ShippedCommit {
  return { sha, subject, at, url }
}

function repoDeploys(repo: string, { deploys, commits }: RepoEvents): DeployEntry[] {
  const bySha = new Map(commits.map((commit) => [commit.sha, commit]))
  const lastSuccess = new Map<string, string>()
  return [...deploys].sort(oldestFirst).map((deploy) => {
    const target = deploy.workflow.toLowerCase()
    const range = rangeOf(deploy.sha, lastSuccess.get(target) ?? null, bySha)
    if (deploy.result === 'success') lastSuccess.set(target, deploy.sha)
    return {
      id: `${repo}:${deploy.id}`,
      repo,
      target: deploy.workflow,
      at: deploy.at,
      result: deploy.result,
      url: deploy.url,
      commits: range.commits.map(shippedCommit),
      gap: range.gap,
    }
  })
}

export function buildDeploys(events: ReadonlyMap<string, RepoEvents>): DeployEntry[] {
  return [...events]
    .flatMap(([repo, repoEvents]) => repoDeploys(repo, repoEvents))
    .sort((a, b) => newestFirst(a, b) || a.id.localeCompare(b.id))
}
