import { isRecord } from '../../shared/guards.js'
import { isStage, STAGES } from '../../shared/projects.js'
import type { Ticket, TicketFields } from '../../shared/tickets.js'
import type { ParseResult } from '../projects/waiting.js'

const TITLE_MAX = 200
const LINK_MAX = 2000
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const SESSION_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/
const FIELDS = new Set(['title', 'project', 'status', 'session', 'link'])

class InvalidField extends Error {}

function title(value: unknown): string {
  if (typeof value !== 'string') throw new InvalidField('title must be text')
  const trimmed = value.trim()
  if (trimmed === '') throw new InvalidField('title must not be empty')
  if (trimmed.length > TITLE_MAX) {
    throw new InvalidField(`title must be at most ${TITLE_MAX} characters`)
  }
  return trimmed
}

function status(value: unknown): TicketFields['status'] {
  if (!isStage(value)) throw new InvalidField(`status must be one of ${STAGES.join(', ')}`)
  return value
}

function matching(value: unknown, pattern: RegExp, error: string): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !pattern.test(value)) throw new InvalidField(error)
  return value
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:' && value.length <= LINK_MAX
  } catch {
    return false
  }
}

function link(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !isHttpsUrl(value)) {
    throw new InvalidField('link must be an https URL')
  }
  return value
}

const READERS = {
  title,
  status,
  project: (value: unknown) => matching(value, REPO_NAME, 'project must be a repo name'),
  session: (value: unknown) =>
    matching(value, SESSION_NAME, 'session must be a worker name or address'),
  link,
}

function fieldsOf(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) throw new InvalidField('body must be an object')
  const unknown = Object.keys(body).find((key) => !FIELDS.has(key))
  if (unknown !== undefined) throw new InvalidField(`unknown field ${unknown}`)
  return body
}

function parsed<T>(read: () => T): ParseResult<T> {
  try {
    return { ok: true, value: read() }
  } catch (error) {
    if (error instanceof InvalidField) return { ok: false, error: error.message }
    throw error
  }
}

export function parseNewTicket(body: unknown): ParseResult<TicketFields> {
  return parsed(() => {
    const fields = fieldsOf(body)
    return {
      title: READERS.title(fields.title),
      project: READERS.project(fields.project ?? null),
      status: READERS.status(fields.status ?? 'todo'),
      session: READERS.session(fields.session ?? null),
      link: READERS.link(fields.link ?? null),
    }
  })
}

export function parseTicketChange(body: unknown): ParseResult<Partial<TicketFields>> {
  return parsed(() => {
    const fields = fieldsOf(body)
    const change: Partial<TicketFields> = {}
    if ('title' in fields) change.title = READERS.title(fields.title)
    if ('project' in fields) change.project = READERS.project(fields.project)
    if ('status' in fields) change.status = READERS.status(fields.status)
    if ('session' in fields) change.session = READERS.session(fields.session)
    if ('link' in fields) change.link = READERS.link(fields.link)
    if (Object.keys(change).length === 0) throw new InvalidField('nothing to change')
    return change
  })
}

export function parseStoredTicket(value: unknown): Ticket | null {
  if (!isRecord(value)) return null
  const { id, createdAt, updatedAt, ...rest } = value
  const fields = parseNewTicket(rest)
  if (!fields.ok || typeof id !== 'string') return null
  if (typeof createdAt !== 'string' || typeof updatedAt !== 'string') return null
  return { id, ...fields.value, createdAt, updatedAt }
}
