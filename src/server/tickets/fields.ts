import { isRecord } from '../../shared/guards.js'
import { isStage, STAGES } from '../../shared/projects.js'
import type { Ticket, TicketFields } from '../../shared/tickets.js'
import type { ParseResult } from '../projects/waiting.js'
import { fieldsOf, InvalidField, link, matching, parsed, project, text } from '../field-readers.js'

const TITLE_MAX = 200
const SESSION_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/
const FIELDS = new Set(['title', 'project', 'status', 'session', 'link'])

function status(value: unknown): TicketFields['status'] {
  if (!isStage(value)) throw new InvalidField(`status must be one of ${STAGES.join(', ')}`)
  return value
}

const READERS = {
  title: text('title', TITLE_MAX),
  status,
  project,
  session: (value: unknown) =>
    matching(value, SESSION_NAME, 'session must be a worker name or address'),
  link,
}

export function parseNewTicket(body: unknown): ParseResult<TicketFields> {
  return parsed(() => {
    const fields = fieldsOf(body, FIELDS)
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
    const fields = fieldsOf(body, FIELDS)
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
