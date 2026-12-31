import type { Readable } from 'node:stream'
import type { WaitingItem } from '../../shared/waiting.js'
import {
  invalid,
  jsonBody,
  METHOD_NOT_ALLOWED,
  NOT_FOUND,
  STORE_INVALID,
  type ApiAnswer,
} from '../api-answer.js'
import { isRecord } from '../../shared/guards.js'
import type { TicketStore } from '../tickets/store.js'
import { isWaitingNumber, parseNewWaiting, parseWaitingChange } from './fields.js'
import type { WaitingStore, WaitingWrite } from './store.js'

export interface WaitingRouteDeps {
  waiting: Pick<WaitingStore, 'current' | 'add' | 'update' | 'moveNext'>
  tickets: Pick<TicketStore, 'current'>
}

const NUMBER = /^[1-9][0-9]{0,8}$/
const LISTS = new Map<string, (item: WaitingItem) => boolean>([
  ['open', (item) => item.status === 'open'],
  ['closed', (item) => item.status === 'closed'],
  ['all', () => true],
])

function refused(written: Exclude<WaitingWrite, { ok: true }>): ApiAnswer {
  if (written.error === 'number_taken') {
    const { next } = written
    return {
      status: 409,
      body: { error: 'number_taken', next, message: `numbers below ${next} are taken` },
    }
  }
  return written.error === 'not_found' ? NOT_FOUND : STORE_INVALID
}

function unknownTicket(deps: WaitingRouteDeps, ticket: string | null | undefined): string | null {
  if (ticket === null || ticket === undefined) return null
  const known = deps.tickets.current().tickets.some((each) => each.id === ticket)
  return known ? null : `no ticket ${ticket}`
}

function answered(written: WaitingWrite, status: number): ApiAnswer {
  return written.ok ? { status, body: { item: written.item } } : refused(written)
}

async function create(deps: WaitingRouteDeps, req: Readable): Promise<ApiAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const draft = parseNewWaiting(body.value)
  if (!draft.ok) return invalid(draft.error)
  const missing = unknownTicket(deps, draft.value.fields.ticket)
  if (missing !== null) return invalid(missing)
  return answered(await deps.waiting.add(draft.value), 201)
}

async function change(deps: WaitingRouteDeps, n: number, req: Readable): Promise<ApiAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const fields = parseWaitingChange(body.value)
  if (!fields.ok) return invalid(fields.error)
  const missing = unknownTicket(deps, fields.value.ticket)
  if (missing !== null) return invalid(missing)
  return answered(await deps.waiting.update(n, fields.value), 200)
}

async function moveNext(deps: WaitingRouteDeps, req: Readable): Promise<ApiAnswer> {
  const body = await jsonBody(req)
  if (!('value' in body)) return body
  const next = isRecord(body.value) ? body.value.next : undefined
  if (!isWaitingNumber(next)) return invalid('next must be a positive whole number')
  const moved = await deps.waiting.moveNext(next)
  return moved.ok ? { status: 200, body: { next: moved.next } } : refused(moved)
}

export function listWaiting(deps: WaitingRouteDeps, status: string | null): ApiAnswer {
  const shown = LISTS.get(status ?? 'open')
  if (shown === undefined) return invalid('status must be open, closed or all')
  return { status: 200, body: { items: deps.waiting.current().items.filter(shown) } }
}

export async function writeWaiting(
  deps: WaitingRouteDeps,
  method: string,
  segment: string | null,
  req: Readable
): Promise<ApiAnswer> {
  if (segment === null) return method === 'POST' ? create(deps, req) : METHOD_NOT_ALLOWED
  if (segment === 'next') return method === 'POST' ? moveNext(deps, req) : METHOD_NOT_ALLOWED
  if (!NUMBER.test(segment)) return NOT_FOUND
  return method === 'PATCH' ? change(deps, Number(segment), req) : METHOD_NOT_ALLOWED
}
