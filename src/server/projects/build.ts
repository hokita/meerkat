import {
  STAGES,
  type ProjectCard,
  type WaitingItem,
  type WaitingNote,
  type WorkerChip,
} from '../../shared/projects.js'
import type { Ticket } from '../../shared/tickets.js'
import type { Card } from '../../shared/types.js'
import type { WorkerFacts } from '../supervisor.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { GithubPull, GithubSnapshot } from './github-parse.js'
import type { LocalFacts } from './local-work.js'
import { card } from './card.js'
import { isRecent, pullChip, pullPlacement, unfinishedPulls } from './pulls.js'
import { landingCards } from './landings.js'
import { shaCi, taskStage, WATCHED_CI, workerStage, type Placement, type ShaCi } from './stages.js'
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
  herdrConnected: boolean
  now: number
}

export interface BuiltProjects {
  cards: ProjectCard[]
  watched: string[]
}

const ACTIVE_TASK = new Set(['running', 'blocked', 'waiting for user', 'planned', 'queued'])
const DONE_SHOWN_MS = 7 * 24 * 60 * 60 * 1000
const STUCK_WORKER = new Set(['blocked', 'error'])
const NEEDS_WORKER = new Set(['running', 'waiting for user'])
const WORKER_CLOSED: Placement = { stage: 'done', pill: { text: 'worker closed', tone: 'plain' } }

interface Context {
  input: ProjectsInput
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

function findSession(names: readonly string[], ctx: Context): Card | undefined {
  return sessionIn(ctx.input.sessions, names)
}

function isLinked(item: WaitingItem, links: Links): boolean {
  return (
    (item.task !== null && links.names.includes(item.task)) ||
    (item.pr !== null && links.pulls.includes(item.pr)) ||
    (item.plan !== null && links.plans.includes(item.plan))
  )
}

function linkedItems(links: Links, ctx: Context): WaitingItem[] {
  return ctx.input.waiting.filter((item) => isLinked(item, links))
}

function waitingNote({ n, text }: WaitingItem): WaitingNote {
  return { n, text }
}

function planLinks(items: readonly WaitingItem[]): string[] {
  return items.flatMap((item) => (item.plan === null ? [] : [item.plan]))
}

function sessionCi(session: Card, local: LocalFacts | null, ctx: Context): ShaCi | null {
  const sha = local?.git.pushed ?? null
  if (sha === null) return null
  const ci = shaCi(ctx.input.events.get(session.repo), sha)
  if (WATCHED_CI.has(ci)) ctx.watched.add(session.repo)
  return ci
}

function workerPlacement(
  session: Card,
  status: string | null,
  linked: boolean,
  ctx: Context
): Placement {
  const local = ctx.input.local(session.address)
  return workerStage({
    ci: sessionCi(session, local, ctx),
    label: ctx.input.workers.get(session.address)?.stage ?? null,
    activity: local?.activity ?? null,
    kept: local?.kept ?? false,
    waitingForUser: status === 'waiting for user',
    linkedWaiting: linked,
    taskDone: status === 'done',
    status: session.status,
  })
}

function needsYou(card: ProjectCard): boolean {
  const stuck = card.worker !== null && STUCK_WORKER.has(card.worker.status)
  return stuck || card.waiting.length > 0 || (card.pill !== null && card.pill.tone !== 'plain')
}

function compareCards(a: ProjectCard, b: ProjectCard): number {
  return (
    STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) ||
    Number(needsYou(b)) - Number(needsYou(a)) ||
    (b.date ?? '').localeCompare(a.date ?? '') ||
    a.title.localeCompare(b.title)
  )
}

function absorbedTasks(session: Card, ctx: Context): TaskRow[] {
  return ctx.input.tasks.filter(
    (row) =>
      isShownTask(row, ctx.input.now) && findSession(row.workers, ctx)?.address === session.address
  )
}

function liveSession(ticket: Ticket, sessions: readonly Card[]): Card | undefined {
  return ticket.session === null ? undefined : sessionIn(sessions, [ticket.session])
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

function ticketCard(ticket: Ticket, ctx: Context): Placed {
  const holds = ctx.holders.has(ticket.id)
  const session = holds ? liveSession(ticket, ctx.input.sessions) : undefined
  const names = [
    ...(ticket.session === null || !holds ? [] : [ticket.session]),
    ...(session === undefined ? [] : sessionNames(session)),
  ]
  const rows = session === undefined ? [] : absorbedTasks(session, ctx)
  const links = {
    names: [...new Set([...names, ...rows.flatMap((row) => row.workers)])],
    pulls: rows.flatMap((row) => row.pulls),
    plans: rows.flatMap((row) => row.plans),
  }
  const linked = linkedItems(links, ctx)
  const placement =
    session === undefined ? null : workerPlacement(session, null, linked.length > 0, ctx)
  return {
    links,
    card: card({
      id: `ticket:${ticket.id}`,
      title: ticket.title,
      stage: ticket.status,
      repo: ticket.project ?? session?.repo ?? null,
      pill: placement?.pill ?? null,
      waiting: linked.map(waitingNote),
      plans: [...new Set([...links.plans, ...planLinks(linked)])],
      pulls: links.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
      worker: session === undefined ? null : workerChip(session),
      ticket: ticket.id,
      link: ticket.link,
      date: ticket.updatedAt.slice(0, 10),
    }),
  }
}

function isShownTask(row: TaskRow, now: number): boolean {
  if (ACTIVE_TASK.has(row.status)) return true
  return row.status === 'done' && now - Date.parse(row.date) <= DONE_SHOWN_MS
}

function knownPulls(urls: readonly string[], ctx: Context): GithubPull[] {
  return urls.flatMap((url) => {
    const pull = ctx.pulls.get(url)
    return pull === undefined ? [] : [pull]
  })
}

function taskPlacement(
  row: TaskRow,
  session: Card | undefined,
  linked: boolean,
  ctx: Context
): Placement {
  if (session !== undefined) return workerPlacement(session, row.status, linked, ctx)
  const pulls = unfinishedPulls(knownPulls(row.pulls, ctx))
  if (pulls !== null) return pulls
  const closed = ctx.input.herdrConnected && NEEDS_WORKER.has(row.status) && !linked
  return closed ? WORKER_CLOSED : taskStage(row.status, linked)
}

function taskCards(row: TaskRow, index: number, session: Card | undefined, ctx: Context): Placed[] {
  const names = [...row.workers, ...(session === undefined ? [] : sessionNames(session))]
  const links = { names, pulls: row.pulls, plans: row.plans }
  const linked = linkedItems(links, ctx)
  const placement = taskPlacement(row, session, linked.length > 0, ctx)
  const itemRepos = linked.flatMap((item) => (item.repo === null ? [] : [item.repo]))
  const named = row.repos.length > 0 ? row.repos : [...new Set(itemRepos)]
  const repos = named.length > 0 ? named : [null]
  return repos.map((repo) => ({
    links,
    card: card({
      id: `task:${index}:${repo ?? ''}`,
      title: row.task,
      ...placement,
      repo,
      waiting: linked.map(waitingNote),
      plans: [...new Set([...row.plans, ...planLinks(linked)])],
      pulls: row.pulls.map((url) => pullChip(url, ctx.pulls.get(url))),
      worker: session === undefined ? null : workerChip(session),
      date: row.date,
    }),
  }))
}

export function sessionCardId(address: string): string {
  return `session:${address}`
}

function sessionCard(session: Card, ctx: Context): Placed {
  const links = { names: sessionNames(session), pulls: [], plans: [] }
  const linked = linkedItems(links, ctx)
  return {
    links,
    card: card({
      id: sessionCardId(session.address),
      title: session.title ?? session.name ?? session.address,
      ...workerPlacement(session, null, linked.length > 0, ctx),
      repo: session.repo,
      waiting: linked.map(waitingNote),
      plans: planLinks(linked),
      worker: workerChip(session),
    }),
  }
}

function pullCard(pull: GithubPull, ctx: Context): Placed {
  const links = { names: [], pulls: [pull.url], plans: [] }
  const linked = linkedItems(links, ctx)
  return {
    links,
    card: card({
      id: `pull:${pull.url}`,
      title: pull.title,
      ...pullPlacement(pull),
      repo: pull.repo,
      waiting: linked.map(waitingNote),
      plans: planLinks(linked),
      pulls: [pullChip(pull.url, pull)],
      date: pull.mergedAt?.slice(0, 10) ?? null,
    }),
  }
}

function waitingCard(item: WaitingItem): ProjectCard {
  return card({
    id: `waiting:${item.n}`,
    title: item.text,
    stage: 'todo',
    repo: item.repo,
    waiting: [waitingNote(item)],
    plans: planLinks([item]),
    date: item.since,
  })
}

function withUnlinkedPulls(placed: readonly Placed[], ctx: Context): Placed[] {
  const linked = new Set(placed.flatMap(({ links }) => links.pulls))
  const pulls = (ctx.input.github?.pulls ?? []).filter(
    (pull) => !linked.has(pull.url) && isRecent(pull, ctx.input.now)
  )
  return [...placed, ...pulls.map((pull) => pullCard(pull, ctx))]
}

function shownTasks(ctx: Context, claimed: Set<string>): Placed[] {
  const { tasks, now } = ctx.input
  return tasks.flatMap((row, index) => {
    if (!isShownTask(row, now)) return []
    const session = findSession(row.workers, ctx)
    if (session !== undefined && claimed.has(session.address)) return []
    return taskCards(row, index, session, ctx)
  })
}

export function buildProjects(input: ProjectsInput): BuiltProjects {
  const ctx: Context = {
    input,
    pulls: new Map((input.github?.pulls ?? []).map((pull) => [pull.url, pull])),
    watched: new Set(),
    holders: sessionHolders(input.tickets, input.sessions),
  }
  const tickets = input.tickets.map((ticket) => ticketCard(ticket, ctx))
  const claimed = new Set(tickets.flatMap(({ card: each }) => each.worker?.address ?? []))
  const tasks = shownTasks(ctx, claimed)
  for (const { card: each } of tasks) if (each.worker !== null) claimed.add(each.worker.address)
  const sessions = input.sessions
    .filter((session) => session.name !== null && !claimed.has(session.address))
    .map((session) => sessionCard(session, ctx))
  const placed = withUnlinkedPulls([...tickets, ...tasks, ...sessions], ctx)
  const loose = input.waiting.filter((item) => !placed.some(({ links }) => isLinked(item, links)))
  const landings = landingCards(input.events, input.now)
  for (const repo of landings.watched) ctx.watched.add(repo)
  const cards = [
    ...placed.map(({ card: each }) => each),
    ...loose.map(waitingCard),
    ...landings.cards,
  ]
  return { cards: cards.sort(compareCards), watched: [...ctx.watched].sort() }
}
