import type http from 'node:http'
import { guardRefusal, type ApiAnswer } from './api-answer.js'
import { checkWriteRequest } from './guard.js'
import type { TicketStore } from './tickets/store.js'
import { listTickets, writeTicket } from './tickets/routes.js'
import type { WaitingStore } from './waiting/store.js'
import { listWaiting, writeWaiting } from './waiting/routes.js'

export interface StoreRouteDeps {
  tickets: Pick<TicketStore, 'current' | 'add' | 'update' | 'remove'>
  waiting: Pick<WaitingStore, 'current' | 'add' | 'update' | 'moveNext'>
  token: string
  port: number
}

const TICKETS = '/api/tickets'
const TICKET_ROUTE = /^\/api\/tickets\/([^/]+)$/
const WAITING = '/api/waiting'
const WAITING_ROUTE = /^\/api\/waiting\/([^/]+)$/

function guarded(
  req: http.IncomingMessage,
  deps: StoreRouteDeps,
  write: () => Promise<ApiAnswer>
): Promise<ApiAnswer> {
  const guard = checkWriteRequest(req, deps.token, deps.port)
  return guard === 'ok' ? write() : Promise.resolve(guardRefusal(guard))
}

export async function storeAnswer(
  req: http.IncomingMessage,
  pathname: string,
  deps: StoreRouteDeps
): Promise<ApiAnswer | null> {
  const method = req.method ?? 'GET'
  const ticket = TICKET_ROUTE.exec(pathname)
  const item = WAITING_ROUTE.exec(pathname)
  if (pathname === TICKETS && method === 'GET') {
    return listTickets(deps.tickets, deps.waiting.current().items)
  }
  if (pathname === TICKETS || ticket !== null) {
    const id = ticket === null ? null : (ticket[1] ?? '')
    return guarded(req, deps, () => writeTicket(deps.tickets, method, id, req))
  }
  if (pathname === WAITING && method === 'GET') {
    const status = new URL(req.url ?? '/', 'http://localhost').searchParams.get('status')
    return listWaiting(deps, status)
  }
  if (pathname === WAITING || item !== null) {
    const segment = item === null ? null : (item[1] ?? '')
    return guarded(req, deps, () => writeWaiting(deps, method, segment, req))
  }
  return null
}
