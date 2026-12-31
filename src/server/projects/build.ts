import {
  STAGES,
  type Pill,
  type ProjectCard,
  type WaitingFileItem,
  type WorkerChip,
} from '../../shared/projects.js'
import type { Ticket } from '../../shared/tickets.js'
import type { WaitingCard, WaitingItem } from '../../shared/waiting.js'
import type { Card } from '../../shared/types.js'
import type { WorkerFacts } from '../supervisor.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { GithubPull, GithubSnapshot } from './github-parse.js'
import type { LocalFacts } from './local-work.js'
import { isDate } from '../waiting/fields.js'
import { pullChip } from './pulls.js'
import { shaCi, WATCHED_CI, workerStage, type Placement, type ShaCi } from './stages.js'
import type { TaskRow } from './tasks.js'

export interface ProjectsInput {
  tasks: readonly TaskRow[]
  waiting: readonly WaitingItem[]
  waitingFile: readonly WaitingFileItem[]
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
  watched: string[]
}

const ACTIVE_TASK = new Set(['running', 'blocked', 'waiting for user', 'planned', 'queued'])
const DONE_TASK_MS = 7 * 24 * 60 * 60 * 1000
const STUCK_WORKER = new Set(['blocked', 'error'])
const NO_TICKET: Pill = { text: 'no ticket', tone: 'plain' }

interface Context {
  input: ProjectsInput
  fileItems: readonly WaitingFileItem[]
  pulls: ReadonlyMap<string, GithubPull>
  watched: Set<string>
  holders: ReadonlySet<string>
}

interface Links {
  names: string[]
  pulls: readonly string[]
  plans: readonly string[]
}

interface Placed {
  card: ProjectCard
  links: Links
}

const NO_LINKS: Links = { names: [], pulls: [], plans: [] }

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

function isLinked(item: WaitingFileItem, links: Links): boolean {
  return (
    (item.task !== null && links.names.includes(item.task)) ||
    (item.pr !== null && links.pulls.includes(item.pr)) ||
    (item.plan !== null && links.plans.includes(item.plan))
  )
}

function linkedItems(links: Links, ctx: Context): WaitingFileItem[] {
  return ctx.fileItems.filter((item) => isLinked(item, links))
}

function planLinks(items: readonly WaitingFileItem[]): string[] {
  return items.flatMap((item) => (item.plan === null ? [] : [item.plan]))
}

function openItems(input: ProjectsInput): WaitingItem[] {
  return input.waiting.filter((item) => item.status === 'open')
}

function ticketNumbers(ticket: Ticket, ctx: Context): number[] {
  return openItems(ctx.input)
    .filter((item) => item.ticket === ticket.id)
    .map((item) => item.n)
}

function textOrNull(value: string | null): string | null {
  return value === null || value === '' ? null : value
}

function fileCard(item: WaitingFileItem): WaitingCard {
  return {
    n: item.n,
    title: item.text,
    project: item.repo,
    options: null,
    recommendation: null,
    impact: null,
    detail: null,
    ticket: null,
    link: textOrNull(item.plan) ?? textOrNull(item.pr),
    since: item.since !== null && isDate(item.since) ? item.since : null,
  }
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

function waitingCards(input: ProjectsInput, fileItems: readonly WaitingFileItem[]): WaitingCard[] {
  const cards = [
    ...openItems(input).map((item) => itemCard(item, input)),
    ...fileItems.map(fileCard),
  ]
  return cards.sort((a, b) => a.n - b.n)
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
    names: [...new Set([...sessionNames(session), ...rows.flatMap((row) => row.workers)])],
    pulls: [...new Set(rows.flatMap((row) => row.pulls))],
    plans: [...new Set(rows.flatMap((row) => row.plans))],
  }
}

function sessionHolders(tickets: readonly Ticket[], sessions: readonly Card[]): Set<string> {
  const bySession = new Map<string, Ticket[]>()
  for (const ticket of tickets) {
    if (ticket.session === null) continue
    const key = liveSession(ticket, sessions)?.address ?? ticket.session
    bySession.set(key, [...(bySession.get(key) ?? []), ticket])
  }
  return new Set(
    [...bySession.values()].flatMap((held) => {
      const open = held.filter((ticket) => ticket.status !== 'done')
      if (open.length > 0) return open.map((ticket) => ticket.id)
      const newest = held.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a))
      return [newest.id]
    })
  )
}

function ticketLinks(ticket: Ticket, session: Card | undefined, ctx: Context): Links {
  if (!ctx.holders.has(ticket.id) || ticket.session === null) return NO_LINKS
  if (session === undefined) return { ...NO_LINKS, names: [ticket.session] }
  const links = sessionLinks(session, ctx)
  return { ...links, names: [...new Set([ticket.session, ...links.names])] }
}

function ticketCard(ticket: Ticket, ctx: Context): Placed {
  const live = liveSession(ticket, ctx.input.sessions)
  const session = ctx.holders.has(ticket.id) ? live : undefined
  const links = ticketLinks(ticket, session, ctx)
  const linked = linkedItems(links, ctx)
  const placement = session === undefined ? null : workerPlacement(session, linked.length > 0, ctx)
  return {
    links,
    card: card({
      id: `ticket:${ticket.id}`,
      title: ticket.title,
      stage: ticket.status,
      repo: ticketRepo(ticket, ctx.input.sessions),
      pill: placement?.pill ?? null,
      waiting: [...ticketNumbers(ticket, ctx), ...linked.map((item) => item.n)].sort(
        (a, b) => a - b
      ),
      plans: [...new Set([...links.plans, ...planLinks(linked)])],
      pulls: links.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
      worker: session === undefined ? null : workerChip(session),
      ticket: ticket.id,
      link: ticket.link,
      date: ticket.updatedAt.slice(0, 10),
    }),
  }
}

export function sessionCardId(address: string): string {
  return `session:${address}`
}

function untrackedWorkerCard(session: Card, ctx: Context): Placed {
  const links = sessionLinks(session, ctx)
  const linked = linkedItems(links, ctx)
  return {
    links,
    card: card({
      id: sessionCardId(session.address),
      title: session.title ?? session.name ?? session.address,
      stage: workerPlacement(session, linked.length > 0, ctx).stage,
      repo: session.repo,
      pill: NO_TICKET,
      waiting: linked.map((item) => item.n),
      plans: [...new Set([...links.plans, ...planLinks(linked)])],
      pulls: links.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
      worker: workerChip(session),
    }),
  }
}

export function buildProjects(input: ProjectsInput): BuiltProjects {
  const inScope = (repo: string | null): boolean => repo !== null && input.projects.includes(repo)
  const tickets = input.tickets.filter((ticket) => inScope(ticketRepo(ticket, input.sessions)))
  const held = new Set(input.waiting.map((item) => item.n))
  const fileItems = input.waitingFile.filter((item) => !held.has(item.n))
  const ctx: Context = {
    input,
    fileItems,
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
  const placed = [
    ...tickets.map((ticket) => ticketCard(ticket, ctx)),
    ...untracked.map((session) => untrackedWorkerCard(session, ctx)),
  ]
  const cards = placed.map(({ card: each }) => each)
  return {
    waiting: waitingCards(input, fileItems),
    cards: cards.sort(compareCards),
    watched: [...ctx.watched].sort(),
  }
}
