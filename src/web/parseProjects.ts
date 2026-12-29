import { isRecord } from '../shared/guards'
import type { HerdrConnection } from '../shared/types'
import {
  PROJECT_STATUSES,
  type Lane,
  type ProjectCard,
  type ProjectsView,
  type PullChip,
  type SourceState,
  type WaitingItem,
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
const FILE_SOURCES: readonly unknown[] = ['tasks', 'waiting']

const isText = (value: unknown): value is string => typeof value === 'string'
const isNullableText = (value: unknown): boolean => value === null || isText(value)
const isTime = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value)

function isListOf<T>(value: unknown, check: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(check)
}

function isWaitingItem(value: unknown): value is WaitingItem {
  return (
    isRecord(value) &&
    Number.isInteger(value.n) &&
    isText(value.text) &&
    ['repo', 'task', 'pr', 'plan', 'since'].every((key) => isNullableText(value[key]))
  )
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
    AGENT_STATUSES.includes(value.status)
  )
}

function isCard(value: unknown): value is ProjectCard {
  return (
    isRecord(value) &&
    isText(value.id) &&
    isText(value.title) &&
    PROJECT_STATUSES.some((status) => status === value.status) &&
    isNullableText(value.reason) &&
    isListOf(value.waiting, (n): n is number => Number.isInteger(n)) &&
    isListOf(value.plans, isText) &&
    isListOf(value.pulls, isPullChip) &&
    (value.worker === null || isWorkerChip(value.worker)) &&
    isNullableText(value.date)
  )
}

function isLane(value: unknown): value is Lane {
  return isRecord(value) && isNullableText(value.repo) && isListOf(value.cards, isCard)
}

function isSource(value: unknown): value is SourceState {
  if (!isRecord(value)) return false
  const file = FILE_SOURCES.includes(value.source)
  const github = value.source === 'github'
  switch (value.state) {
    case 'ok':
      return (file || github) && isTime(value.checkedAt)
    case 'missing':
      return file && isText(value.path)
    case 'invalid':
      return file && isText(value.error)
    case 'loading':
      return github
    case 'unreachable':
      return github && isText(value.error) && (value.checkedAt === null || isTime(value.checkedAt))
    default:
      return false
  }
}

const HERDR_STATES: readonly unknown[] = ['connecting', 'connected', 'disconnected']

function isHerdr(value: unknown): value is HerdrConnection {
  return HERDR_STATES.includes(value)
}

export function parseProjects(body: unknown): ProjectsView | null {
  if (!isRecord(body)) return null
  const { waiting, lanes, quiet, herdr, sources } = body
  if (
    !isHerdr(herdr) ||
    !isListOf(waiting, isWaitingItem) ||
    !isListOf(lanes, isLane) ||
    !isListOf(quiet, isText) ||
    !isListOf(sources, isSource)
  ) {
    return null
  }
  return { waiting, lanes, quiet, herdr, sources }
}
