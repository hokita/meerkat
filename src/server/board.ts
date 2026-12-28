import type { AgentStatus, BoardView, Card, Column } from '../shared/types.js'
import type { HcAgent } from './hc/protocol.js'

export interface BoardState {
  readonly cards: ReadonlyMap<string, Card>
  readonly nextEpoch: number
}

const UNKNOWN_REPO = '(unknown)'
const UNNAMED = '(unnamed)'
const REPLY_VISIBLE_MS = 600_000

export function columnOf(status: AgentStatus): Column {
  if (status === 'blocked' || status === 'error') return 'waiting'
  if (status === 'done') return 'done'
  if (status === 'working') return 'working'
  return 'idle'
}

export function repoName(cwd: string, home: string): string {
  const segments = cwd.split('/').filter((segment) => segment !== '')
  const worktreesRoot = `${home.replace(/\/+$/, '')}/.herdr/worktrees/`
  if (cwd.startsWith(worktreesRoot)) {
    const [repo] = cwd.slice(worktreesRoot.length).split('/')
    if (repo) return repo
  }
  return segments[segments.length - 1] ?? UNKNOWN_REPO
}

function supersedesReply(card: Card): boolean {
  if (card.lastReply === null || card.statusEpoch <= card.lastReply.epoch) return false
  return card.status === 'blocked' || card.status === 'idle' || card.status === 'done'
}

function withoutSupersededReply(card: Card): Card {
  return supersedesReply(card) ? { ...card, lastReply: null } : card
}

export function boardFromAgents(
  prev: BoardState | null,
  agents: readonly HcAgent[],
  now: number,
  home: string
): BoardState {
  const cards = new Map<string, Card>()
  let nextEpoch = prev?.nextEpoch ?? 0
  for (const agent of agents) {
    const previous = prev?.cards.get(agent.address)
    const unchanged =
      previous !== undefined &&
      previous.status === agent.status &&
      (agent.statusMs === null || agent.statusMs === previous.since)
    const card: Card = {
      address: agent.address,
      where: agent.where,
      name: agent.name,
      repo: repoName(agent.cwd, home),
      title: agent.title,
      status: agent.status,
      since: unchanged ? previous.since : (agent.statusMs ?? now),
      sinceIsLowerBound: unchanged ? previous.sinceIsLowerBound : agent.statusMs === null,
      progress: previous?.progress ?? null,
      agent: agent.app,
      statusEpoch: unchanged ? previous.statusEpoch : nextEpoch++,
      lastReply: previous?.lastReply ?? null,
      question: unchanged ? previous.question : null,
    }
    cards.set(agent.address, unchanged ? card : withoutSupersededReply(card))
  }
  return { cards, nextEpoch }
}

export interface StatusChange {
  address: string
  status: AgentStatus
  statusMs?: number | null
}

export function applyStatusEvent(state: BoardState, ev: StatusChange, now: number): BoardState {
  const card = state.cards.get(ev.address)
  if (card === undefined || card.status === ev.status) return state
  const cards = new Map(state.cards)
  cards.set(
    ev.address,
    withoutSupersededReply({
      ...card,
      status: ev.status,
      since: ev.statusMs ?? now,
      sinceIsLowerBound: false,
      statusEpoch: state.nextEpoch,
      question: null,
    })
  )
  return { cards, nextEpoch: state.nextEpoch + 1 }
}

export function applyTitle(state: BoardState, address: string, title: string | null): BoardState {
  const card = state.cards.get(address)
  if (card === undefined || card.title === title) return state
  const cards = new Map(state.cards)
  cards.set(address, { ...card, title })
  return { ...state, cards }
}

export function applyProgress(
  state: BoardState,
  address: string,
  text: string,
  now: number
): BoardState {
  const card = state.cards.get(address)
  if (card === undefined || card.progress?.text === text) return state
  const cards = new Map(state.cards)
  cards.set(address, {
    ...card,
    progress: { text, since: now, sinceIsLowerBound: card.progress === null },
  })
  return { ...state, cards }
}

export function applyQuestion(
  state: BoardState,
  address: string,
  question: string | null
): BoardState {
  const card = state.cards.get(address)
  if (card === undefined || card.status !== 'blocked' || card.question === question) return state
  const cards = new Map(state.cards)
  cards.set(address, { ...card, question })
  return { ...state, cards }
}

export function applyReply(
  state: BoardState,
  address: string,
  summary: string,
  now: number
): BoardState {
  const card = state.cards.get(address)
  if (card === undefined) return state
  const cards = new Map(state.cards)
  cards.set(address, { ...card, lastReply: { summary, at: now, epoch: card.statusEpoch } })
  return { ...state, cards }
}

export function bumpEpoch(state: BoardState, address: string): BoardState {
  const card = state.cards.get(address)
  if (card === undefined) return state
  const cards = new Map(state.cards)
  cards.set(address, { ...card, statusEpoch: state.nextEpoch })
  return { cards, nextEpoch: state.nextEpoch + 1 }
}

export function expireReplies(state: BoardState, now: number): BoardState {
  const expired = [...state.cards.values()].filter(
    (card) => card.lastReply !== null && now - card.lastReply.at >= REPLY_VISIBLE_MS
  )
  if (expired.length === 0) return state
  const cards = new Map(state.cards)
  for (const card of expired) cards.set(card.address, { ...card, lastReply: null })
  return { ...state, cards }
}

function bySince(a: Card, b: Card): number {
  return a.since - b.since || compareText(a.address, b.address)
}

function byName(a: Card, b: Card): number {
  return compareText(a.name ?? UNNAMED, b.name ?? UNNAMED) || compareText(a.address, b.address)
}

function compareText(a: string, b: string): number {
  if (a < b) return -1
  return a > b ? 1 : 0
}

export function toView(state: BoardState): BoardView {
  const view: BoardView = { waiting: [], done: [], working: [], idle: [] }
  for (const card of state.cards.values()) view[columnOf(card.status)].push(card)
  view.waiting.sort(bySince)
  view.done.sort(bySince)
  view.working.sort(bySince)
  view.idle.sort(byName)
  return view
}
