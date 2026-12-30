import type { Deploy, DeployResult } from '../../shared/timeline.js'
import type { ParseResult } from '../projects/waiting.js'
import {
  id,
  invalid,
  nodes,
  nullableText,
  pages,
  parsed,
  record,
  text,
  type Json,
} from './github-json.js'

export interface Commit {
  sha: string
  parents: string[]
  subject: string
  at: string
  url: string
}

export interface RepoHistory {
  commits: Commit[]
  deploys: Deploy[]
  pending: string[]
}

const GITHUB_ACTIONS_APP_ID = 15368
const COMMITS_PER_PAGE = 50

export const HISTORY_QUERY = `query($owner: String!, $name: String!, $since: GitTimestamp, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    ref(qualifiedName: "refs/heads/main") {
      target {
        ... on Commit {
          history(first: ${COMMITS_PER_PAGE}, since: $since, after: $endCursor) {
            pageInfo { hasNextPage endCursor }
            nodes {
              oid message committedDate url
              parents(first: 20) { pageInfo { hasNextPage } nodes { oid } }
              checkSuites(first: 10, filterBy: { appId: ${GITHUB_ACTIONS_APP_ID} }) {
                nodes {
                  status conclusion branch { name }
                  workflowRun { databaseId event url createdAt workflow { name } }
                  checkRuns(first: 50, filterBy: { checkType: LATEST }) {
                    pageInfo { hasNextPage }
                    nodes { name status conclusion startedAt }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`

const DEPLOY = /deploy/i
const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const IGNORED = new Set(['SKIPPED', 'NEUTRAL', 'STALE'])
const JOB_STEP_SEPARATOR = ' / '
const MAIN = 'main'

interface Job {
  status: string
  conclusion: string | null
  startedAt: string | null
}

interface PushRun {
  runId: string
  url: string
  createdAt: string
  workflow: string
  status: string
  conclusion: string | null
  jobs: (Job & { name: string })[]
}

function jobOf(value: unknown): Job & { name: string } {
  const job = record(value, 'check run')
  return {
    name: text(job.name, 'check run name'),
    status: text(job.status, 'check run status'),
    conclusion: nullableText(job.conclusion, 'check run conclusion'),
    startedAt: nullableText(job.startedAt, 'check run startedAt'),
  }
}

function hasMore(connection: unknown, what: string): boolean {
  const { hasNextPage } = record(record(connection, what).pageInfo, `${what} pageInfo`)
  if (typeof hasNextPage !== 'boolean') throw invalid(`${what} hasNextPage is not a boolean`)
  return hasNextPage
}

function branchOf(suite: Json): string | null {
  return suite.branch === null ? null : text(record(suite.branch, 'branch').name, 'branch name')
}

function pushRunOf(value: unknown): PushRun | null {
  const suite = record(value, 'check suite')
  if (suite.workflowRun === null || branchOf(suite) !== MAIN) return null
  const run = record(suite.workflowRun, 'workflow run')
  if (text(run.event, 'workflow run event') !== 'push') return null
  const runId = id(run.databaseId, 'workflow run databaseId')
  if (hasMore(suite.checkRuns, 'check runs'))
    throw invalid(`run ${runId} has more jobs than Meerkat reads`)
  return {
    runId,
    url: text(run.url, 'workflow run url'),
    createdAt: text(run.createdAt, 'workflow run createdAt'),
    workflow: text(record(run.workflow, 'workflow').name, 'workflow name'),
    status: text(suite.status, 'check suite status'),
    conclusion: nullableText(suite.conclusion, 'check suite conclusion'),
    jobs: nodes(suite.checkRuns, 'check runs').map(jobOf),
  }
}

function resultOf(jobs: readonly Job[]): DeployResult | null {
  const counted = jobs.filter((job) => job.conclusion === null || !IGNORED.has(job.conclusion))
  if (counted.length === 0) return null
  if (counted.some((job) => job.status !== 'COMPLETED')) return 'running'
  return counted.some((job) => FAILED.has(job.conclusion ?? '')) ? 'failed' : 'success'
}

function targetOf(workflow: string, jobName: string): string | null {
  if (DEPLOY.test(workflow)) return workflow
  const [prefix = jobName] = jobName.split(JOB_STEP_SEPARATOR)
  return DEPLOY.test(prefix) ? prefix : null
}

function jobsByTarget(run: PushRun): Map<string, Job[]> {
  const groups = new Map<string, Job[]>()
  if (run.jobs.length === 0 && DEPLOY.test(run.workflow)) {
    groups.set(run.workflow, [{ status: run.status, conclusion: run.conclusion, startedAt: null }])
  }
  for (const job of run.jobs) {
    const target = targetOf(run.workflow, job.name)
    if (target !== null) groups.set(target, [...(groups.get(target) ?? []), job])
  }
  return groups
}

function startOf(jobs: readonly Job[], fallback: string): string {
  const starts = jobs.flatMap((job) => (job.startedAt === null ? [] : [job.startedAt]))
  return starts.sort()[0] ?? fallback
}

function deploysOf(run: PushRun, sha: string): Deploy[] {
  return [...jobsByTarget(run)].flatMap(([target, jobs]): Deploy[] => {
    const result = resultOf(jobs)
    if (result === null) return []
    return [
      {
        id: `${run.runId}:${target.toLowerCase()}`,
        at: startOf(jobs, run.createdAt),
        workflow: target,
        result,
        url: run.url,
        sha,
      },
    ]
  })
}

function commitOf(node: Json): Commit {
  const [subject = ''] = text(node.message, 'commit message').split('\n')
  const sha = text(node.oid, 'commit oid')
  if (hasMore(node.parents, 'commit parents')) {
    throw invalid(`commit ${sha} has more parents than Meerkat reads`)
  }
  return {
    sha,
    parents: nodes(node.parents, 'commit parents').map((parent) =>
      text(record(parent, 'parent').oid, 'parent oid')
    ),
    subject,
    at: text(node.committedDate, 'commit committedDate'),
    url: text(node.url, 'commit url'),
  }
}

function historyNodes(page: unknown): unknown[] {
  const { data } = record(page, 'history page')
  if (data === undefined) throw invalid('history page has no data')
  const repository = record(record(data, 'history data').repository, 'repository')
  if (repository.ref === null) return []
  const target = record(record(repository.ref, 'ref').target, 'ref target')
  return nodes(target.history, 'history')
}

function historyOf(body: string): RepoHistory {
  const history: RepoHistory = { commits: [], deploys: [], pending: [] }
  for (const page of pages(body, 'history pages')) {
    for (const value of historyNodes(page)) {
      const node = record(value, 'commit')
      const commit = commitOf(node)
      history.commits.push(commit)
      for (const suite of nodes(node.checkSuites, 'check suites')) {
        const run = pushRunOf(suite)
        if (run === null) continue
        if (run.status !== 'COMPLETED' && !history.pending.includes(commit.sha)) {
          history.pending.push(commit.sha)
        }
        history.deploys.push(...deploysOf(run, commit.sha))
      }
    }
  }
  return history
}

export function parseHistoryPages(body: string): ParseResult<RepoHistory> {
  return parsed(() => historyOf(body))
}
