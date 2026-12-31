import { isRecord } from '../../shared/guards.js'
import type { ListedTicket, Ticket } from '../../shared/tickets.js'
import {
  MeerkatClientError,
  refusal,
  request,
  type Answer,
  type LocalApiDeps,
} from '../local-api.js'
import { parseStoredTicket } from './fields.js'

export interface TicketDraft {
  title: string
  project?: string
  status?: string
  session?: string
  link?: string
}

export interface TicketClient {
  list(): Promise<ListedTicket[]>
  add(draft: TicketDraft): Promise<Ticket>
  move(id: string, status: string): Promise<Ticket>
  remove(id: string): Promise<void>
}

const STORE = 'tickets'

function ticketOf(answer: Answer): Ticket {
  const ticket = isRecord(answer.body) ? parseStoredTicket(answer.body.ticket) : null
  if (ticket === null) throw new MeerkatClientError('Meerkat sent no ticket')
  return ticket
}

function isNumberList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((each) => Number.isInteger(each))
}

function parseListedTicket(value: unknown): ListedTicket | null {
  if (!isRecord(value)) return null
  const { needsYou, waiting, ...rest } = value
  const ticket = parseStoredTicket(rest)
  if (ticket === null || typeof needsYou !== 'boolean' || !isNumberList(waiting)) return null
  return { ...ticket, needsYou, waiting }
}

function ticketsOf(answer: Answer): ListedTicket[] {
  const list = isRecord(answer.body) ? answer.body.tickets : null
  if (!Array.isArray(list)) throw new MeerkatClientError('Meerkat sent no tickets')
  const tickets = list.map(parseListedTicket).filter((ticket) => ticket !== null)
  if (tickets.length !== list.length) throw new MeerkatClientError('Meerkat sent a broken ticket')
  return tickets
}

function ticketPath(id: string): string {
  return `/api/tickets/${encodeURIComponent(id)}`
}

export function createTicketClient(deps: LocalApiDeps): TicketClient {
  return {
    async list() {
      const answer = await request(deps, 'GET', '/api/tickets')
      if (answer.status !== 200) throw refusal(answer, STORE, null)
      return ticketsOf(answer)
    },
    async add(draft) {
      const answer = await request(deps, 'POST', '/api/tickets', draft)
      if (answer.status !== 201) throw refusal(answer, STORE, null)
      return ticketOf(answer)
    },
    async move(id, status) {
      const answer = await request(deps, 'PATCH', ticketPath(id), { status })
      if (answer.status !== 200) throw refusal(answer, STORE, `no ticket ${id}`)
      return ticketOf(answer)
    },
    async remove(id) {
      const answer = await request(deps, 'DELETE', ticketPath(id))
      if (answer.status !== 204) throw refusal(answer, STORE, `no ticket ${id}`)
    },
  }
}
