import type { Lane, ProjectCard, WaitingItem, WorkerChip } from '../../shared/projects.js'
import type { Card } from '../../shared/types.js'
import type { GithubPull, GithubSnapshot } from './github-parse.js'
import { toLanes, type Placed } from './lanes.js'
import { failedDeploy, isRecent, openOrShipped, pullChip, type PullsVerdict } from './pulls.js'
import type { TaskRow } from './tasks.js'

export interface ProjectsInput {
  tasks: readonly TaskRow[]
  waiting: readonly WaitingItem[]
  sessions: readonly Card[]
  github: GithubSnapshot | null
  now: number
}

export interface BuiltProjects {
  waiting: WaitingItem[]
  lanes: Lane[]
  quiet: string[]
}

const ACTIVE_TASK = new Set(['running', 'blocked', 'waiting for user', 'planned'])
const FINISHED_TASK = new Set(['done', 'waiting for user'])
const STUCK_WORKER = new Set(['blocked', 'error'])
const SHOWN_UNLINKED_WORKER = new Set(['working', 'blocked', 'error'])
const QUIET_MS = 90 * 24 * 60 * 60 * 1000

interface Context {
  input: ProjectsInput
  pulls: ReadonlyMap<string, GithubPull>
}

function workerChip(session: Card): WorkerChip {
  return { address: session.address, name: session.name, status: session.status }
}

function namesSession(names: readonly string[], session: Card): boolean {
  return names.includes(session.address) || (session.name !== null && names.includes(session.name))
}

function planLinks(items: readonly WaitingItem[]): string[] {
  return [...new Set(items.flatMap((item) => (item.plan === null ? [] : [item.plan])))]
}

function knownPulls(urls: readonly string[], ctx: Context): GithubPull[] {
  return urls.flatMap((url) => {
    const pull = ctx.pulls.get(url)
    return pull === undefined ? [] : [pull]
  })
}

function waitingFor(row: TaskRow, worker: Card | undefined, item: WaitingItem): boolean {
  const names = worker === undefined ? row.workers : [...row.workers, worker.address, worker.name]
  return (
    (item.task !== null && names.includes(item.task)) ||
    (item.pr !== null && row.pulls.includes(item.pr)) ||
    (item.plan !== null && row.plans.includes(item.plan))
  )
}

function taskStatus(
  row: TaskRow,
  plans: readonly string[],
  worker: Card | undefined,
  pulls: readonly GithubPull[]
): PullsVerdict {
  if (worker !== undefined && STUCK_WORKER.has(worker.status)) {
    return { status: 'blocked', reason: null }
  }
  const fromPulls =
    failedDeploy(pulls) ?? openOrShipped(pulls, FINISHED_TASK.has(row.status), row.pulls.length)
  if (row.status === 'blocked') return { status: 'blocked', reason: 'blocked' }
  if (fromPulls !== null) return fromPulls
  if (row.status === 'planned') return { status: 'planned', reason: null }
  if (row.status === 'waiting for user') {
    return plans.length > 0
      ? { status: 'planned', reason: null }
      : { status: 'blocked', reason: 'waiting for you' }
  }
  return { status: 'in_progress', reason: null }
}

function isShown(row: TaskRow, ctx: Context): boolean {
  if (ACTIVE_TASK.has(row.status)) return true
  return (
    row.status === 'done' &&
    knownPulls(row.pulls, ctx).some((pull) => isRecent(pull, ctx.input.now))
  )
}

function taskCards(row: TaskRow, index: number, ctx: Context): Placed[] {
  const worker = ctx.input.sessions.find((session) => namesSession(row.workers, session))
  const linked = ctx.input.waiting.filter((item) => waitingFor(row, worker, item))
  const plans = [...new Set([...row.plans, ...planLinks(linked)])]
  const card = {
    title: row.task,
    ...taskStatus(row, plans, worker, knownPulls(row.pulls, ctx)),
    waiting: linked.map((item) => item.n),
    plans,
    pulls: row.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
    worker: worker === undefined ? null : workerChip(worker),
    date: row.date,
  }
  const waitingRepos = [
    ...new Set(linked.flatMap((item) => (item.repo === null ? [] : [item.repo]))),
  ]
  const named = row.repos.length > 0 ? row.repos : waitingRepos
  const repos = named.length > 0 ? named : [null]
  return repos.map((repo) => ({ repo, card: { id: `task:${index}:${repo ?? ''}`, ...card } }))
}

export function sessionCardId(address: string): string {
  return `session:${address}`
}

function sessionCard(session: Card, waiting: readonly WaitingItem[]): ProjectCard {
  const stuck = STUCK_WORKER.has(session.status)
  const linked = waiting.filter((item) => item.task !== null && namesSession([item.task], session))
  return {
    id: sessionCardId(session.address),
    title: session.title ?? session.name ?? session.address,
    status: stuck ? 'blocked' : 'in_progress',
    reason: null,
    waiting: linked.map((item) => item.n),
    plans: planLinks(linked),
    pulls: [],
    worker: workerChip(session),
    date: null,
  }
}

function pullCard(pull: GithubPull, waiting: readonly WaitingItem[]): Placed {
  const linked = waiting.filter((item) => item.pr === pull.url)
  const verdict = failedDeploy([pull]) ??
    openOrShipped([pull], true, 1) ?? { status: 'in_review', reason: null }
  return {
    repo: pull.repo,
    card: {
      id: `pull:${pull.url}`,
      title: pull.title,
      ...verdict,
      waiting: linked.map((item) => item.n),
      plans: planLinks(linked),
      pulls: [pullChip(pull.url, pull)],
      worker: null,
      date: pull.mergedAt?.slice(0, 10) ?? null,
    },
  }
}

function quietRepos(github: GithubSnapshot | null, lanes: readonly Lane[], now: number): string[] {
  const busy = new Set(lanes.map((lane) => lane.repo))
  return (github?.repos ?? [])
    .flatMap(({ name, pushedAt }) => (pushedAt === null ? [] : [{ name, pushedAt }]))
    .filter((repo) => !busy.has(repo.name) && now - Date.parse(repo.pushedAt) <= QUIET_MS)
    .sort((a, b) => b.pushedAt.localeCompare(a.pushedAt))
    .map((repo) => repo.name)
}

export function buildProjects(input: ProjectsInput): BuiltProjects {
  const ctx: Context = {
    input,
    pulls: new Map((input.github?.pulls ?? []).map((pull) => [pull.url, pull])),
  }
  const shown = input.tasks.flatMap((row, index) => (isShown(row, ctx) ? [{ row, index }] : []))
  const placed = shown.flatMap(({ row, index }) => taskCards(row, index, ctx))
  const cards = placed.map(({ card }) => card)
  const linkedWorkers = new Set(
    cards.flatMap((card) => (card.worker === null ? [] : [card.worker.address]))
  )
  const linkedPulls = new Set(shown.flatMap(({ row }) => row.pulls))
  const workers = input.sessions
    .filter((session) => session.name !== null && SHOWN_UNLINKED_WORKER.has(session.status))
    .filter((session) => !linkedWorkers.has(session.address))
    .map((session) => ({ repo: session.repo, card: sessionCard(session, input.waiting) }))
  const pulls = (input.github?.pulls ?? [])
    .filter((pull) => !linkedPulls.has(pull.url) && isRecent(pull, input.now))
    .map((pull) => pullCard(pull, input.waiting))
  const lanes = toLanes([...placed, ...workers, ...pulls])
  return { waiting: [...input.waiting], lanes, quiet: quietRepos(input.github, lanes, input.now) }
}
