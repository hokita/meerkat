import type {
  AgentStatus,
  BoardView,
  Card,
  HerdrConnection,
  Prompt,
  PromptOption,
} from '../shared/types'

export interface OutputBody {
  text: string
  truncated: boolean
  prompt: Prompt
}

const NO_PROMPT: Prompt = { kind: 'none' }
const STATUSES: readonly string[] = [
  'idle',
  'working',
  'blocked',
  'done',
  'error',
  'unknown',
] satisfies AgentStatus[]
const CONNECTIONS = ['connecting', 'connected', 'disconnected'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

function isTime(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function isProgress(value: unknown): boolean {
  return (
    value === null ||
    (isRecord(value) &&
      typeof value['text'] === 'string' &&
      isTime(value['since']) &&
      typeof value['sinceIsLowerBound'] === 'boolean')
  )
}

function isLastReply(value: unknown): boolean {
  return (
    value === null ||
    (isRecord(value) &&
      typeof value['summary'] === 'string' &&
      isTime(value['at']) &&
      Number.isInteger(value['epoch']))
  )
}

function isCard(value: unknown): value is Card {
  return (
    isRecord(value) &&
    typeof value['address'] === 'string' &&
    typeof value['repo'] === 'string' &&
    isNullableString(value['where']) &&
    isNullableString(value['name']) &&
    isNullableString(value['title']) &&
    isNullableString(value['agent']) &&
    isNullableString(value['question']) &&
    typeof value['status'] === 'string' &&
    STATUSES.includes(value['status']) &&
    isTime(value['since']) &&
    typeof value['sinceIsLowerBound'] === 'boolean' &&
    Number.isInteger(value['statusEpoch']) &&
    isProgress(value['progress']) &&
    isLastReply(value['lastReply'])
  )
}

function cardsOf(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(isCard) ? value : null
}

export function parseBoardView(value: unknown): BoardView | null {
  if (!isRecord(value)) return null
  const waiting = cardsOf(value['waiting'])
  const done = cardsOf(value['done'])
  const working = cardsOf(value['working'])
  const idle = cardsOf(value['idle'])
  if (waiting === null || done === null || working === null || idle === null) return null
  return { waiting, done, working, idle }
}

export function parseConnection(value: unknown): HerdrConnection | null {
  if (!isRecord(value)) return null
  return CONNECTIONS.find((connection) => connection === value['herdr']) ?? null
}

function isOption(value: unknown): value is PromptOption {
  return (
    isRecord(value) &&
    Number.isInteger(value['n']) &&
    typeof value['label'] === 'string' &&
    isNullableString(value['description']) &&
    typeof value['approving'] === 'boolean'
  )
}

function isOptions(value: unknown): boolean {
  return Array.isArray(value) && value.every(isOption)
}

function isPrompt(value: Record<string, unknown>): value is Prompt {
  const strings = (...names: string[]) => names.every((name) => typeof value[name] === 'string')
  switch (value['kind']) {
    case 'none':
      return true
    case 'idle':
    case 'unrecognized':
      return strings('fingerprint')
    case 'permission':
      return strings('fingerprint', 'tool', 'request', 'question') && isOptions(value['options'])
    case 'choice':
      return (
        strings('fingerprint', 'question') &&
        isNullableString(value['header']) &&
        (value['freeTextOption'] === null || Number.isInteger(value['freeTextOption'])) &&
        isOptions(value['options'])
      )
    default:
      return false
  }
}

export function parsePrompt(value: unknown): Prompt | null {
  return isRecord(value) && isPrompt(value) ? value : null
}

export function parseOutput(value: unknown): OutputBody | null {
  if (!isRecord(value)) return null
  const { text, truncated } = value
  if (typeof text !== 'string' || typeof truncated !== 'boolean') return null
  return { text, truncated, prompt: parsePrompt(value['prompt']) ?? NO_PROMPT }
}
