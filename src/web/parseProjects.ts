import { isRecord } from '../shared/guards'
import { isListOf, isNullableText, isSource, isText, isTime } from './parseShared'
import type { HerdrConnection } from '../shared/types'
import {
  isStage,
  type HiddenProject,
  type Pill,
  type ProjectCard,
  type ProjectsView,
  type PullChip,
  type WorkerChip,
} from '../shared/projects'
import type { WaitingCard } from '../shared/waiting'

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

function isWholeNumber(value: unknown): value is number {
  return Number.isInteger(value)
}

function isWaitingCard(value: unknown): value is WaitingCard {
  return (
    isRecord(value) &&
    isWholeNumber(value.n) &&
    isText(value.title) &&
    isNullableText(value.project) &&
    (value.options === null || isListOf(value.options, isText)) &&
    isNullableText(value.recommendation) &&
    isNullableText(value.impact) &&
    isNullableText(value.detail) &&
    isNullableText(value.ticket) &&
    isNullableText(value.link) &&
    isNullableText(value.since)
  )
}

function isCard(value: unknown): value is ProjectCard {
  return (
    isRecord(value) &&
    isText(value.id) &&
    isText(value.title) &&
    isStage(value.stage) &&
    isNullableText(value.repo) &&
    (value.pill === null || isPill(value.pill)) &&
    isListOf(value.waiting, isWholeNumber) &&
    isListOf(value.plans, isText) &&
    isListOf(value.pulls, isPullChip) &&
    (value.worker === null || isWorkerChip(value.worker)) &&
    isNullableText(value.ticket) &&
    isNullableText(value.link) &&
    isNullableText(value.date)
  )
}

function isHiddenProject(value: unknown): value is HiddenProject {
  return isRecord(value) && isText(value.project) && isWholeNumber(value.tickets)
}

const HERDR_STATES: readonly unknown[] = ['connecting', 'connected', 'disconnected']

function isHerdr(value: unknown): value is HerdrConnection {
  return HERDR_STATES.includes(value)
}

export function parseProjects(body: unknown): ProjectsView | null {
  if (!isRecord(body)) return null
  const { waiting, cards, projects, hidden, herdr, sources } = body
  if (!isHerdr(herdr) || !isListOf(cards, isCard) || !isListOf(sources, isSource)) return null
  if (!isListOf(waiting, isWaitingCard)) return null
  if (!isListOf(projects, isText) || !isListOf(hidden, isHiddenProject)) return null
  return { waiting, cards, projects, hidden, herdr, sources }
}
