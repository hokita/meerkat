import {
  PROJECT_STATUSES,
  type Lane,
  type ProjectCard,
  type ProjectStatus,
  type PullChip,
  type WaitingItem,
  type WorkerChip,
} from '../../shared/projects.js'
import type { Card } from '../../shared/types.js'
import type { TaskRow } from './tasks.js'

export interface ProjectsInput {
  tasks: readonly TaskRow[]
  waiting: readonly WaitingItem[]
  sessions: readonly Card[]
}

export interface BuiltProjects {
  waiting: WaitingItem[]
  lanes: Lane[]
}

const ACTIVE_TASK = new Set(['running', 'blocked', 'waiting for user', 'planned'])
const STUCK_WORKER = new Set(['blocked', 'error'])
const SHOWN_UNLINKED_WORKER = new Set(['working', 'blocked', 'error'])
const PULL_NUMBER = /\/pull\/(\d+)$/

interface Placed {
  repo: string | null
  card: ProjectCard
}

function workerChip(session: Card): WorkerChip {
  return { address: session.address, name: session.name, status: session.status }
}

function pullChip(url: string): PullChip {
  return { url, number: Number(PULL_NUMBER.exec(url)?.[1] ?? 0) }
}

function namesSession(names: readonly string[], session: Card): boolean {
  return names.includes(session.address) || (session.name !== null && names.includes(session.name))
}

function waitingFor(row: TaskRow, worker: Card | undefined, item: WaitingItem): boolean {
  const names = worker === undefined ? row.workers : [...row.workers, worker.address, worker.name]
  return (
    (item.task !== null && names.includes(item.task)) ||
    (item.pr !== null && row.pulls.includes(item.pr)) ||
    (item.plan !== null && row.plans.includes(item.plan))
  )
}

function taskStatus(row: TaskRow, plans: readonly string[], worker: Card | undefined) {
  if (worker !== undefined && STUCK_WORKER.has(worker.status)) {
    return { status: 'blocked' as const, reason: `worker ${worker.status}` }
  }
  if (row.status === 'blocked') return { status: 'blocked' as const, reason: 'blocked' }
  if (row.status === 'planned') return { status: 'planned' as const, reason: null }
  if (row.status === 'waiting for user') {
    return plans.length > 0
      ? { status: 'planned' as const, reason: null }
      : { status: 'blocked' as const, reason: 'waiting for you' }
  }
  return { status: 'in_progress' as const, reason: null }
}

function taskCards(row: TaskRow, index: number, input: ProjectsInput): Placed[] {
  const worker = input.sessions.find((session) => namesSession(row.workers, session))
  const linked = input.waiting.filter((item) => waitingFor(row, worker, item))
  const plans = [...new Set([...row.plans, ...planLinks(linked)])]
  const card = {
    title: row.task,
    ...taskStatus(row, plans, worker),
    waiting: linked.map((item) => item.n),
    plans,
    pulls: row.pulls.map(pullChip),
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

function planLinks(items: readonly WaitingItem[]): string[] {
  return items.flatMap((item) => (item.plan === null ? [] : [item.plan]))
}

function sessionCard(session: Card, waiting: readonly WaitingItem[]): ProjectCard {
  const stuck = STUCK_WORKER.has(session.status)
  const linked = waiting.filter((item) => item.task !== null && namesSession([item.task], session))
  return {
    id: `session:${session.address}`,
    title: session.title ?? session.name ?? session.address,
    status: stuck ? 'blocked' : 'in_progress',
    reason: stuck ? `worker ${session.status}` : null,
    waiting: linked.map((item) => item.n),
    plans: [...new Set(planLinks(linked))],
    pulls: [],
    worker: workerChip(session),
    date: null,
  }
}

function laneFinder(known: ReadonlySet<string>): (repo: string) => string {
  return (repo) => {
    if (known.has(repo)) return repo
    const parents = [...known].filter((name) => repo.startsWith(`${name}-`))
    return parents.sort((a, b) => b.length - a.length)[0] ?? repo
  }
}

function byStatusThenNewest(a: ProjectCard, b: ProjectCard): number {
  const rank = (status: ProjectStatus): number => PROJECT_STATUSES.indexOf(status)
  return rank(a.status) - rank(b.status) || (b.date ?? '').localeCompare(a.date ?? '')
}

function laneKey(lane: Lane): [number, number, number, string] {
  const latest = lane.cards.reduce(
    (max, card) => ((card.date ?? '') > max ? (card.date ?? '') : max),
    ''
  )
  return [
    lane.repo === null ? 1 : 0,
    lane.cards.some((card) => card.waiting.length > 0) ? 0 : 1,
    lane.cards.some((card) => card.status === 'blocked') ? 0 : 1,
    latest,
  ]
}

function compareLanes(a: Lane, b: Lane): number {
  const [aGeneral, aWaits, aBlocked, aLatest] = laneKey(a)
  const [bGeneral, bWaits, bBlocked, bLatest] = laneKey(b)
  return (
    aGeneral - bGeneral ||
    aWaits - bWaits ||
    aBlocked - bBlocked ||
    bLatest.localeCompare(aLatest) ||
    (a.repo ?? '').localeCompare(b.repo ?? '')
  )
}

function toLanes(placed: readonly Placed[]): Lane[] {
  const lanes = new Map<string | null, ProjectCard[]>()
  for (const { repo, card } of placed) lanes.set(repo, [...(lanes.get(repo) ?? []), card])
  return [...lanes]
    .map(([repo, cards]) => ({ repo, cards: cards.sort(byStatusThenNewest) }))
    .sort(compareLanes)
}

export function buildProjects(input: ProjectsInput): BuiltProjects {
  const active = input.tasks.flatMap((row, index) =>
    ACTIVE_TASK.has(row.status) ? [{ row, index }] : []
  )
  const placed = active.flatMap(({ row, index }) => taskCards(row, index, input))
  const linkedWorkers = new Set(
    placed.flatMap(({ card }) => (card.worker === null ? [] : [card.worker.address]))
  )
  const known = new Set([
    ...active.flatMap(({ row }) => row.repos),
    ...input.waiting.flatMap((item) => (item.repo === null ? [] : [item.repo])),
  ])
  const laneFor = laneFinder(known)
  const unlinked = input.sessions
    .filter((session) => session.name !== null && SHOWN_UNLINKED_WORKER.has(session.status))
    .filter((session) => !linkedWorkers.has(session.address))
    .map((session) => ({ repo: laneFor(session.repo), card: sessionCard(session, input.waiting) }))
  return { waiting: [...input.waiting], lanes: toLanes([...placed, ...unlinked]) }
}
