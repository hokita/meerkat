import type { CiState, CodexState, DeployState } from '../../shared/projects.js'
import { isRecord } from '../../shared/guards.js'
import type { ParseResult } from '../parse-result.js'

interface GithubRepo {
  name: string
  fullName: string
  pushedAt: string | null
}

export interface GithubPull {
  repo: string
  url: string
  number: number
  title: string
  state: 'open' | 'merged'
  draft: boolean
  mergedAt: string | null
  codex: CodexState | null
  ci: CiState | null
  deploy: DeployState | null
}

export interface GithubSnapshot {
  repos: GithubRepo[]
  pulls: GithubPull[]
}

type Json = Record<string, unknown>

const CODEX_LOGIN = 'chatgpt-codex-connector'
const CODEX_CLEAN = "Didn't find any major issues"
const DEPLOY_WORKFLOW = /deploy/i
const FAILED_CONCLUSIONS = new Set([
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'STARTUP_FAILURE',
  'ACTION_REQUIRED',
])
const IGNORED_CONCLUSIONS = new Set(['SKIPPED', 'NEUTRAL', 'STALE'])
const CI_STATES: Record<string, CiState> = {
  SUCCESS: 'passing',
  FAILURE: 'failing',
  ERROR: 'failing',
  PENDING: 'pending',
  EXPECTED: 'pending',
}

class InvalidGithub extends Error {}

function record(value: unknown, what: string): Json {
  if (!isRecord(value)) throw new InvalidGithub(`${what} is not an object`)
  return value
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new InvalidGithub(`${what} is not text`)
  return value
}

function nullableText(value: unknown, what: string): string | null {
  return value === null || value === undefined ? null : text(value, what)
}

function nodes(connection: unknown, what: string): Json[] {
  const list = record(connection, what).nodes
  if (!Array.isArray(list)) throw new InvalidGithub(`${what}.nodes is not a list`)
  return list.map((node: unknown, i: number) => record(node, `${what}.nodes[${i}]`))
}

function login(actor: unknown): string {
  return isRecord(actor) && typeof actor.login === 'string' ? actor.login : ''
}

function isCodex(actor: unknown): boolean {
  return login(actor).startsWith(CODEX_LOGIN)
}

function headCommit(pull: Json): Json | null {
  const [node] = nodes(pull.commits, 'commits')
  return node === undefined ? null : record(node.commit, 'commit')
}

function codexState(pull: Json, head: Json | null): CodexState {
  const oid = head === null ? null : text(head.oid, 'commit.oid')
  const committed = head === null ? '' : text(head.committedDate, 'commit.committedDate')
  const thumbs = nodes(pull.reactions, 'reactions').some(
    (reaction) =>
      isCodex(reaction.user) && text(reaction.createdAt, 'reaction.createdAt') > committed
  )
  const reviews = nodes(pull.reviews, 'reviews').filter(
    (review) => isCodex(review.author) && isRecord(review.commit) && review.commit.oid === oid
  )
  if (thumbs || reviews.some((review) => String(review.body).includes(CODEX_CLEAN)))
    return 'approved'
  return reviews.length > 0 ? 'commented' : 'waiting'
}

function ciState(head: Json | null): CiState | null {
  const rollup = head?.statusCheckRollup
  if (!isRecord(rollup)) return null
  return CI_STATES[text(rollup.state, 'statusCheckRollup.state')] ?? null
}

function isDeployRun(suite: Json): boolean {
  const run = suite.workflowRun
  if (!isRecord(run) || run.event !== 'push' || !isRecord(run.workflow)) return false
  return DEPLOY_WORKFLOW.test(String(run.workflow.name))
}

function deployState(pull: Json): DeployState {
  const merge = pull.mergeCommit
  if (!isRecord(merge)) return 'none'
  const runs = nodes(merge.checkSuites, 'checkSuites')
    .filter(isDeployRun)
    .filter((suite) => !IGNORED_CONCLUSIONS.has(String(suite.conclusion)))
  if (runs.length === 0) return 'none'
  if (runs.some((suite) => FAILED_CONCLUSIONS.has(String(suite.conclusion)))) return 'failed'
  if (runs.some((suite) => suite.status !== 'COMPLETED')) return 'running'
  return 'success'
}

function parsePull(repo: string, pull: Json): GithubPull {
  const number = pull.number
  if (typeof number !== 'number') throw new InvalidGithub('pull.number is not a number')
  const merged = pull.state === 'MERGED'
  const head = headCommit(pull)
  return {
    repo,
    url: text(pull.url, 'pull.url'),
    number,
    title: text(pull.title, 'pull.title'),
    state: merged ? 'merged' : 'open',
    draft: pull.isDraft === true,
    mergedAt: nullableText(pull.mergedAt, 'pull.mergedAt'),
    codex: merged ? null : codexState(pull, head),
    ci: ciState(head),
    deploy: merged ? deployState(pull) : null,
  }
}

function parseSnapshot(body: unknown): GithubSnapshot {
  const json = record(body, 'response')
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new InvalidGithub(String(record(json.errors[0], 'error').message))
  }
  const viewer = record(record(json.data, 'data').viewer, 'viewer')
  const repos = nodes(viewer.repositories, 'repositories').filter(
    (repo) => repo.isArchived !== true
  )
  return {
    repos: repos.map((repo) => ({
      name: text(repo.name, 'repo.name'),
      fullName: text(repo.nameWithOwner, 'repo.nameWithOwner'),
      pushedAt: nullableText(repo.pushedAt, 'repo.pushedAt'),
    })),
    pulls: repos.flatMap((repo) =>
      nodes(repo.pullRequests, 'pullRequests')
        .filter((pull) => pull.state === 'OPEN' || pull.state === 'MERGED')
        .map((pull) => parsePull(text(repo.name, 'repo.name'), pull))
    ),
  }
}

export function parseGithub(body: string): ParseResult<GithubSnapshot> {
  try {
    return { ok: true, value: parseSnapshot(JSON.parse(body)) }
  } catch (error) {
    if (error instanceof InvalidGithub || error instanceof SyntaxError) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}
