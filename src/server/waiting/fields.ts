import { isRecord } from '../../shared/guards.js'
import {
  WAITING_STATUSES,
  type WaitingChange,
  type WaitingFields,
  type WaitingItem,
  type WaitingStatus,
} from '../../shared/waiting.js'
import {
  fieldsOf,
  InvalidField,
  link,
  matching,
  nullable,
  parsed,
  project,
  text,
  TICKET_ID,
} from '../field-readers.js'
import type { ParseResult } from '../projects/waiting.js'

export interface NewWaiting {
  fields: WaitingFields
  since: string | null
  n: number | null
}

const OPTIONS_MAX = 6
const N_MAX = 999_999_999
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EDITABLE = [
  'title',
  'project',
  'options',
  'recommendation',
  'impact',
  'detail',
  'ticket',
  'link',
] as const
const NEW_FIELDS = new Set<string>([...EDITABLE, 'since', 'n'])
const CHANGE_FIELDS = new Set<string>([...EDITABLE, 'status'])

const option = text('option', 200)

function options(value: unknown): string[] | null {
  if (value === null) return null
  if (!Array.isArray(value) || value.length > OPTIONS_MAX) {
    throw new InvalidField(`options must be a list of up to ${OPTIONS_MAX}`)
  }
  return value.map(option)
}

const READERS: { [K in keyof WaitingFields]: (value: unknown) => WaitingFields[K] } = {
  title: text('title', 300),
  project,
  options,
  recommendation: nullable(text('recommendation', 500)),
  impact: nullable(text('impact', 500)),
  detail: nullable(text('detail', 2000)),
  ticket: (value) => matching(value, TICKET_ID, 'ticket must be a ticket id like k12'),
  link,
}

export function isDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

function since(value: unknown): string | null {
  if (value === undefined) return null
  if (typeof value !== 'string' || !isDate(value)) {
    throw new InvalidField('since must be a date like 2026-12-31')
  }
  return value
}

export function isWaitingNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= N_MAX
}

export function isNextNumber(value: unknown): value is number {
  return value === N_MAX + 1 || isWaitingNumber(value)
}

function number(value: unknown): number | null {
  if (value === undefined) return null
  if (!isWaitingNumber(value)) throw new InvalidField('n must be a positive whole number')
  return value
}

function status(value: unknown): WaitingStatus {
  const known = WAITING_STATUSES.find((each) => each === value)
  if (known === undefined) throw new InvalidField('status must be open or closed')
  return known
}

function readFields(fields: Record<string, unknown>): WaitingFields {
  return {
    title: READERS.title(fields.title),
    project: READERS.project(fields.project ?? null),
    options: READERS.options(fields.options ?? null),
    recommendation: READERS.recommendation(fields.recommendation ?? null),
    impact: READERS.impact(fields.impact ?? null),
    detail: READERS.detail(fields.detail ?? null),
    ticket: READERS.ticket(fields.ticket ?? null),
    link: READERS.link(fields.link ?? null),
  }
}

export function parseNewWaiting(body: unknown): ParseResult<NewWaiting> {
  return parsed(() => {
    const fields = fieldsOf(body, NEW_FIELDS)
    return { fields: readFields(fields), since: since(fields.since), n: number(fields.n) }
  })
}

function changeOf<K extends keyof WaitingFields>(
  key: K,
  fields: Record<string, unknown>
): Partial<WaitingFields> {
  return key in fields ? { [key]: READERS[key](fields[key]) } : {}
}

export function parseWaitingChange(body: unknown): ParseResult<WaitingChange> {
  return parsed(() => {
    const fields = fieldsOf(body, CHANGE_FIELDS)
    const change: WaitingChange = Object.assign({}, ...EDITABLE.map((key) => changeOf(key, fields)))
    if ('status' in fields) change.status = status(fields.status)
    if (Object.keys(change).length === 0) throw new InvalidField('nothing to change')
    return change
  })
}

function stamp(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

export function parseStoredWaiting(value: unknown): WaitingItem | null {
  if (!isRecord(value)) return null
  const { n, since: day, status: state, closedAt, createdAt, updatedAt, ...rest } = value
  const fields = parsed(() => readFields(fieldsOf(rest, new Set(EDITABLE))))
  const open = parsed(() => status(state))
  const created = stamp(createdAt)
  const updated = stamp(updatedAt)
  if (!fields.ok || !open.ok || !isWaitingNumber(n) || created === null || updated === null) {
    return null
  }
  if (typeof day !== 'string' || !isDate(day)) return null
  if (closedAt !== null && typeof closedAt !== 'string') return null
  return {
    n,
    ...fields.value,
    since: day,
    status: open.value,
    closedAt,
    createdAt: created,
    updatedAt: updated,
  }
}
