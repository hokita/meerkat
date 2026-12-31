import { isRecord } from '../shared/guards'
import { isListOf, isNullableText, isSource, isText, isTime } from './parseShared'
import type { HerdrConnection } from '../shared/types'
import {
  isStage,
  type Pill,
  type ProjectCard,
  type ProjectsView,
  type PullChip,
  type WaitingNote,
  type WorkerChip,
} from '../shared/projects'

const AGENT_STATUSES: readonly unknown[] = [
  'idle',
  'working',
  'blocked',
  'done',
  'error',
  'unknown',
]
const PULL_STATES: readonly unknown[] = ['open', 'merged', null]
const CODEX_STATES: readonly unknown[] = ['waiting', 'approved', 'commented', null]
const CI_STATES: readonly unknown[] = ['passing', 'failing', 'pending', null]
const DEPLOY_STATES: readonly unknown[] = ['none', 'running', 'success', 'failed', null]
const PILL_TONES: readonly unknown[] = ['plain', 'attention', 'bad']

function isPill(value: unknown): value is Pill {
  return isRecord(value) && isText(value.text) && PILL_TONES.includes(value.tone)
}

function isPullChip(value: unknown): value is PullChip {
  return (
    isRecord(value) &&
    isText(value.url) &&
    Number.isInteger(value.number) &&
    PULL_STATES.includes(value.state) &&
    typeof value.draft === 'boolean' &&
    CODEX_STATES.includes(value.codex) &&
    CI_STATES.includes(value.ci) &&
    DEPLOY_STATES.includes(value.deploy)
  )
}

function isWorkerChip(value: unknown): value is WorkerChip {
  return (
    isRecord(value) &&
    isText(value.address) &&
    isNullableText(value.name) &&
    AGENT_STATUSES.includes(value.status) &&
    isTime(value.since) &&
    typeof value.sinceIsLowerBound === 'boolean'
  )
}

function isWaitingNote(value: unknown): value is WaitingNote {
  return isRecord(value) && Number.isInteger(value.n) && isText(value.text)
}

function isCard(value: unknown): value is ProjectCard {
  return (
    isRecord(value) &&
    isText(value.id) &&
    isText(value.title) &&
    isStage(value.stage) &&
    isNullableText(value.repo) &&
    (value.pill === null || isPill(value.pill)) &&
    isListOf(value.waiting, isWaitingNote) &&
    isListOf(value.plans, isText) &&
    isListOf(value.pulls, isPullChip) &&
    (value.worker === null || isWorkerChip(value.worker)) &&
    isNullableText(value.ticket) &&
    isNullableText(value.link) &&
    isNullableText(value.date)
  )
}

const HERDR_STATES: readonly unknown[] = ['connecting', 'connected', 'disconnected']

function isHerdr(value: unknown): value is HerdrConnection {
  return HERDR_STATES.includes(value)
}

export function parseProjects(body: unknown): ProjectsView | null {
  if (!isRecord(body)) return null
  const { cards, herdr, sources } = body
  if (!isHerdr(herdr) || !isListOf(cards, isCard) || !isListOf(sources, isSource)) return null
  return { cards, herdr, sources }
}
