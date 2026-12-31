import type { Readable } from 'node:stream'
import type { ListedTicket } from '../../shared/tickets.js'
import type { WaitingItem } from '../../shared/waiting.js'
import {
  invalid,
  jsonBody,
  METHOD_NOT_ALLOWED,
  NOT_FOUND,
  STORE_INVALID,
  type ApiAnswer,
} from '../api-answer.js'
import { TICKET_ID } from '../field-readers.js'
import { parseNewTicket, parseTicketChange } from './fields.js'
import type { TicketStore } from './store.js'

const WRITE_ERRORS = { not_found: NOT_FOUND, store_invalid: STORE_INVALID } as const

type Store = Pick<TicketStore, 'current' | 'add' | 'update' | 'remove'>

async function create(store: Store, req: Readable): Promise<ApiAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const fields = parseNewTicket(body.value)
  if (!fields.ok) return invalid(fields.error)
  const written = await store.add(fields.value)
  return written.ok
    ? { status: 201, body: { ticket: written.ticket } }
    : WRITE_ERRORS[written.error]
}

async function change(store: Store, id: string, req: Readable): Promise<ApiAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const fields = parseTicketChange(body.value)
  if (!fields.ok) return invalid(fields.error)
  const written = await store.update(id, fields.value)
  return written.ok
    ? { status: 200, body: { ticket: written.ticket } }
    : WRITE_ERRORS[written.error]
}

async function remove(store: Store, id: string): Promise<ApiAnswer> {
  const removed = await store.remove(id)
  return removed.ok ? { status: 204, body: null } : WRITE_ERRORS[removed.error]
}

export function listTickets(store: Store, waiting: readonly WaitingItem[]): ApiAnswer {
  const open = waiting.filter((item) => item.status === 'open')
  const tickets: ListedTicket[] = store.current().tickets.map((ticket) => {
    const numbers = open.filter((item) => item.ticket === ticket.id).map((item) => item.n)
    return { ...ticket, needsYou: numbers.length > 0, waiting: numbers }
  })
  return { status: 200, body: { tickets } }
}

export async function writeTicket(
  store: Store,
  method: string,
  id: string | null,
  req: Readable
): Promise<ApiAnswer> {
  if (id === null) return method === 'POST' ? create(store, req) : METHOD_NOT_ALLOWED
  if (!TICKET_ID.test(id)) return NOT_FOUND
  if (method === 'PATCH') return change(store, id, req)
  if (method === 'DELETE') return remove(store, id)
  return METHOD_NOT_ALLOWED
}
