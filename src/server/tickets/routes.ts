import type { Readable } from 'node:stream'
import { readBody } from '../reply.js'
import { parseNewTicket, parseTicketChange } from './fields.js'
import type { TicketStore } from './store.js'

export interface TicketAnswer {
  status: number
  body: unknown
}

const MAX_TICKET_BODY_BYTES = 16 * 1024
const TICKET_ID = /^k[1-9][0-9]{0,8}$/
const WRITE_ERRORS = {
  not_found: { status: 404, body: { error: 'not_found' } },
  store_invalid: { status: 503, body: { error: 'store_invalid' } },
} as const

type Store = Pick<TicketStore, 'current' | 'add' | 'update' | 'remove'>

async function jsonBody(req: Readable): Promise<{ value: unknown } | TicketAnswer> {
  const body = await readBody(req, MAX_TICKET_BODY_BYTES)
  if (body.kind === 'too_large') return { status: 413, body: { error: 'body_too_large' } }
  try {
    const value: unknown = JSON.parse(body.text)
    return { value }
  } catch {
    return { status: 400, body: { error: 'invalid_body' } }
  }
}

function invalid(message: string): TicketAnswer {
  return { status: 400, body: { error: 'invalid', message } }
}

async function create(store: Store, req: Readable): Promise<TicketAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const fields = parseNewTicket(body.value)
  if (!fields.ok) return invalid(fields.error)
  const written = await store.add(fields.value)
  return written.ok
    ? { status: 201, body: { ticket: written.ticket } }
    : WRITE_ERRORS[written.error]
}

async function change(store: Store, id: string, req: Readable): Promise<TicketAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const fields = parseTicketChange(body.value)
  if (!fields.ok) return invalid(fields.error)
  const written = await store.update(id, fields.value)
  return written.ok
    ? { status: 200, body: { ticket: written.ticket } }
    : WRITE_ERRORS[written.error]
}

async function remove(store: Store, id: string): Promise<TicketAnswer> {
  const removed = await store.remove(id)
  return removed.ok ? { status: 204, body: null } : WRITE_ERRORS[removed.error]
}

export function listTickets(store: Store): TicketAnswer {
  return { status: 200, body: { tickets: store.current().tickets } }
}

export async function writeTicket(
  store: Store,
  method: string,
  id: string | null,
  req: Readable
): Promise<TicketAnswer> {
  if (id === null) {
    return method === 'POST' ? create(store, req) : { status: 405, body: { error: 'method' } }
  }
  if (!TICKET_ID.test(id)) return { status: 404, body: { error: 'not_found' } }
  if (method === 'PATCH') return change(store, id, req)
  if (method === 'DELETE') return remove(store, id)
  return { status: 405, body: { error: 'method' } }
}
