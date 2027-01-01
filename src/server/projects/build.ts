import {
  STAGES,
  type HiddenProject,
  type Pill,
  type ProjectCard,
  type Stage,
  type WorkerChip,
} from '../../shared/projects.js'
import type { Ticket } from '../../shared/tickets.js'
import type { WaitingCard, WaitingItem } from '../../shared/waiting.js'
import type { Card } from '../../shared/types.js'
import type { WorkerFacts } from '../supervisor.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { GithubPull, GithubSnapshot } from './github-parse.js'
import type { LocalFacts } from './local-work.js'
import { pullChip } from './pulls.js'
import { shaCi, WATCHED_CI, workerStage, type Placement, type ShaCi } from './stages.js'
import type { TaskRow } from './tasks.js'

export interface ProjectsInput {
  tasks: readonly TaskRow[]
  waiting: readonly WaitingItem[]
  sessions: readonly Card[]
  workers: ReadonlyMap<string, WorkerFacts>
  local: (address: string) => LocalFacts | null
  events: ReadonlyMap<string, RepoEvents>
  github: GithubSnapshot | null
  tickets: readonly Ticket[]
  projects: readonly string[]
  now: number
}

export interface BuiltProjects {
  waiting: WaitingCard[]
  cards: ProjectCard[]
  projects: string[]
  hidden: HiddenProject[]
  watched: string[]
}

const ACTIVE_TASK = new Set(['running', 'blocked', 'waiting for user', 'planned', 'queued'])
const DONE_TASK_MS = 7 * 24 * 60 * 60 * 1000
const STUCK_WORKER = new Set(['blocked', 'error'])
const NO_TICKET: Pill = { text: 'no ticket', tone: 'plain' }

interface Context {
  input: ProjectsInput
  pulls: ReadonlyMap<string, GithubPull>
  watched: Set<string>
  holders: Holders
}

interface Links {
  pulls: readonly string[]
  plans: readonly string[]
}

const NO_LINKS: Links = { pulls: [], plans: [] }

function card(fields: Partial<ProjectCard> & Pick<ProjectCard, 'id' | 'title'>): ProjectCard {
  return {
    stage: 'dev',
    repo: null,
    pill: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: null,
    ticket: null,
    link: null,
    date: null,
    ...fields,
  }
}

function workerChip(session: Card): WorkerChip {
  return {
    address: session.address,
    name: session.name,
    status: session.status,
    since: session.since,
    sinceIsLowerBound: session.sinceIsLowerBound,
  }
}

function sessionNames(session: Card): string[] {
  return session.name === null ? [session.address] : [session.address, session.name]
}

function sessionIn(sessions: readonly Card[], names: readonly string[]): Card | undefined {
  return sessions.find((session) => sessionNames(session).some((name) => names.includes(name)))
}

function liveSession(ticket: Ticket, sessions: readonly Card[]): Card | undefined {
  return ticket.session === null ? undefined : sessionIn(sessions, [ticket.session])
}

function ticketRepo(ticket: Ticket, sessions: readonly Card[]): string | null {
  return ticket.project ?? liveSession(ticket, sessions)?.repo ?? null
}

function openItems(input: ProjectsInput): WaitingItem[] {
  return input.waiting.filter((item) => item.status === 'open')
}

function ticketNumbers(ticket: Ticket, ctx: Context): number[] {
  return openItems(ctx.input)
    .filter((item) => item.ticket === ticket.id)
    .map((item) => item.n)
}

function itemCard(item: WaitingItem, input: ProjectsInput): WaitingCard {
  const ticket = input.tickets.find((each) => each.id === item.ticket)
  const project = item.project ?? (ticket === undefined ? null : ticketRepo(ticket, input.sessions))
  return {
    n: item.n,
    title: item.title,
    project,
    options: item.options,
    recommendation: item.recommendation,
    impact: item.impact,
    detail: item.detail,
    ticket: item.ticket,
    link: item.link,
    since: item.since,
  }
}

function waitingCards(input: ProjectsInput): WaitingCard[] {
  return openItems(input)
    .map((item) => itemCard(item, input))
    .sort((a, b) => a.n - b.n)
}

function sessionCi(session: Card, local: LocalFacts | null, ctx: Context): ShaCi | null {
  const sha = local?.git.pushed ?? null
  if (sha === null) return null
  const ci = shaCi(ctx.input.events.get(session.repo), sha)
  if (WATCHED_CI.has(ci)) ctx.watched.add(session.repo)
  return ci
}

function workerPlacement(session: Card, linked: boolean, ctx: Context): Placement {
  const local = ctx.input.local(session.address)
  return workerStage({
    ci: sessionCi(session, local, ctx),
    label: ctx.input.workers.get(session.address)?.stage ?? null,
    activity: local?.activity ?? null,
    kept: local?.kept ?? false,
    linkedWaiting: linked,
    status: session.status,
  })
}

function needsYou(each: ProjectCard): boolean {
  const stuck = each.worker !== null && STUCK_WORKER.has(each.worker.status)
  return stuck || each.waiting.length > 0 || (each.pill !== null && each.pill.tone !== 'plain')
}

function compareCards(a: ProjectCard, b: ProjectCard): number {
  return (
    STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) ||
    Number(needsYou(b)) - Number(needsYou(a)) ||
    (b.date ?? '').localeCompare(a.date ?? '') ||
    a.title.localeCompare(b.title)
  )
}

function isCurrentTask(row: TaskRow, now: number): boolean {
  if (ACTIVE_TASK.has(row.status)) return true
  return row.status === 'done' && now - Date.parse(row.date) <= DONE_TASK_MS
}

function sessionLinks(session: Card, ctx: Context): Links {
  const rows = ctx.input.tasks.filter(
    (row) =>
      isCurrentTask(row, ctx.input.now) &&
      sessionIn(ctx.input.sessions, row.workers)?.address === session.address
  )
  return {
    pulls: [...new Set(rows.flatMap((row) => row.pulls))],
    plans: [...new Set(rows.flatMap((row) => row.plans))],
  }
}

const ACTIVE_STAGES: ReadonlySet<Stage> = new Set(['dev', 'test', 'review', 'deploying'])
const WAITING_TO_LAND: ReadonlySet<Stage> = new Set(['pre-deploy'])
const FINISHED: ReadonlySet<Stage> = new Set(['done'])

interface Holders {
  worker: ReadonlySet<string>
  links: ReadonlySet<string>
}

function newestPerSession(
  tickets: readonly Ticket[],
  sessions: readonly Card[],
  stages: ReadonlySet<Stage>
): Map<string, Ticket> {
  const onSession = new Map<string, Ticket>()
  for (const ticket of tickets) {
    if (ticket.session === null || !stages.has(ticket.status)) continue
    const key = liveSession(ticket, sessions)?.address ?? ticket.session
    const held = onSession.get(key)
    if (held === undefined || ticket.updatedAt > held.updatedAt) onSession.set(key, ticket)
  }
  return onSession
}

function sessionHolders(tickets: readonly Ticket[], sessions: readonly Card[]): Holders {
  const active = newestPerSession(tickets, sessions, ACTIVE_STAGES)
  const queued = newestPerSession(tickets, sessions, WAITING_TO_LAND)
  const done = newestPerSession(tickets, sessions, FINISHED)
  const working = new Map([...queued, ...active])
  const linked = new Map([...done, ...working])
  return {
    worker: new Set([...working.values()].map((ticket) => ticket.id)),
    links: new Set([...linked.values()].map((ticket) => ticket.id)),
  }
}

function ticketLinks(ticket: Ticket, live: Card | undefined, ctx: Context): Links {
  return live === undefined || !ctx.holders.links.has(ticket.id)
    ? NO_LINKS
    : sessionLinks(live, ctx)
}

function ticketCard(ticket: Ticket, ctx: Context): ProjectCard {
  const live = liveSession(ticket, ctx.input.sessions)
  const session = ctx.holders.worker.has(ticket.id) ? live : undefined
  const links = ticketLinks(ticket, live, ctx)
  const waiting = ticketNumbers(ticket, ctx)
  const placement = session === undefined ? null : workerPlacement(session, waiting.length > 0, ctx)
  return card({
    id: `ticket:${ticket.id}`,
    title: ticket.title,
    stage: ticket.status,
    repo: ticketRepo(ticket, ctx.input.sessions),
    pill: placement?.pill ?? null,
    waiting,
    plans: [...links.plans],
    pulls: links.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
    worker: session === undefined ? null : workerChip(session),
    ticket: ticket.id,
    link: ticket.link,
    date: ticket.updatedAt.slice(0, 10),
  })
}

export function sessionCardId(address: string): string {
  return `session:${address}`
}

function untrackedWorkerCard(session: Card, ctx: Context): ProjectCard {
  const links = sessionLinks(session, ctx)
  return card({
    id: sessionCardId(session.address),
    title: session.title ?? session.name ?? session.address,
    stage: workerPlacement(session, false, ctx).stage,
    repo: session.repo,
    pill: NO_TICKET,
    plans: [...links.plans],
    pulls: links.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
    worker: workerChip(session),
  })
}

function hiddenProjects(repos: readonly (string | null)[]): HiddenProject[] {
  const counts = new Map<string, number>()
  for (const repo of repos) if (repo !== null) counts.set(repo, (counts.get(repo) ?? 0) + 1)
  return [...counts]
    .map(([project, tickets]) => ({ project, tickets }))
    .sort((a, b) => a.project.localeCompare(b.project))
}

export function buildProjects(input: ProjectsInput): BuiltProjects {
  const inScope = (repo: string | null): boolean => repo !== null && input.projects.includes(repo)
  const placed = input.tickets.map((ticket) => ({
    ticket,
    repo: ticketRepo(ticket, input.sessions),
  }))
  const tickets = placed.filter(({ repo }) => inScope(repo)).map(({ ticket }) => ticket)
  const ctx: Context = {
    input,
    pulls: new Map((input.github?.pulls ?? []).map((pull) => [pull.url, pull])),
    watched: new Set(),
    holders: sessionHolders(tickets, input.sessions),
  }
  const claimed = new Set(
    input.tickets.flatMap((ticket) => liveSession(ticket, input.sessions)?.address ?? [])
  )
  const untracked = input.sessions.filter(
    (session) => session.name !== null && inScope(session.repo) && !claimed.has(session.address)
  )
  const cards = [
    ...tickets.map((ticket) => ticketCard(ticket, ctx)),
    ...untracked.map((session) => untrackedWorkerCard(session, ctx)),
  ]
  return {
    waiting: waitingCards(input),
    cards: cards.sort(compareCards),
    projects: [...input.projects],
    hidden: hiddenProjects(placed.filter(({ repo }) => !inScope(repo)).map(({ repo }) => repo)),
    watched: [...ctx.watched].sort(),
  }
}
