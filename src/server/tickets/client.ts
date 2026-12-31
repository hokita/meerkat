import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isRecord } from '../../shared/guards.js'
import type { Ticket } from '../../shared/tickets.js'
import { parseStoredTicket } from './fields.js'

export interface TicketClientDeps {
  port: number
  readToken: () => Promise<string | null>
  tokenPath: string
}

export interface TicketDraft {
  title: string
  project?: string
  status?: string
  session?: string
  link?: string
}

export interface TicketClient {
  list(): Promise<Ticket[]>
  add(draft: TicketDraft): Promise<Ticket>
  move(id: string, status: string): Promise<Ticket>
  remove(id: string): Promise<void>
}

interface Answer {
  status: number
  body: unknown
}

const DEFAULT_PORT = 4321

export class TicketClientError extends Error {}

async function request(
  deps: TicketClientDeps,
  method: string,
  route: string,
  body?: unknown
): Promise<Answer> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    const token = await deps.readToken()
    if (token === null) {
      throw new TicketClientError(`no token at ${deps.tokenPath}; start Meerkat first`)
    }
    headers['Content-Type'] = 'application/json'
    headers['X-Meerkat-Token'] = token
  }
  let response: Response
  try {
    response = await fetch(`http://localhost:${deps.port}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new TicketClientError(`Meerkat is not running on localhost:${deps.port}`)
  }
  const text = await response.text()
  return { status: response.status, body: text === '' ? null : JSON.parse(text) }
}

function refusal(answer: Answer, id: string | null): TicketClientError {
  if (answer.status === 404 && id !== null) return new TicketClientError(`no ticket ${id}`)
  if (answer.status === 503) {
    return new TicketClientError('the tickets file is broken; fix it and retry')
  }
  if (answer.status === 403) {
    return new TicketClientError('Meerkat refused the token; restart Meerkat')
  }
  const { body } = answer
  const message = isRecord(body) && typeof body.message === 'string' ? body.message : null
  return new TicketClientError(message ?? `Meerkat answered ${answer.status}`)
}

function ticketOf(answer: Answer): Ticket {
  const ticket = isRecord(answer.body) ? parseStoredTicket(answer.body.ticket) : null
  if (ticket === null) throw new TicketClientError('Meerkat sent no ticket')
  return ticket
}

function ticketsOf(answer: Answer): Ticket[] {
  const list = isRecord(answer.body) ? answer.body.tickets : null
  if (!Array.isArray(list)) throw new TicketClientError('Meerkat sent no tickets')
  const tickets = list.map(parseStoredTicket).filter((ticket) => ticket !== null)
  if (tickets.length !== list.length) throw new TicketClientError('Meerkat sent a broken ticket')
  return tickets
}

function ticketPath(id: string): string {
  return `/api/tickets/${encodeURIComponent(id)}`
}

export function createTicketClient(deps: TicketClientDeps): TicketClient {
  return {
    async list() {
      const answer = await request(deps, 'GET', '/api/tickets')
      if (answer.status !== 200) throw refusal(answer, null)
      return ticketsOf(answer)
    },
    async add(draft) {
      const answer = await request(deps, 'POST', '/api/tickets', draft)
      if (answer.status !== 201) throw refusal(answer, null)
      return ticketOf(answer)
    },
    async move(id, status) {
      const answer = await request(deps, 'PATCH', ticketPath(id), { status })
      if (answer.status !== 200) throw refusal(answer, id)
      return ticketOf(answer)
    },
    async remove(id) {
      const answer = await request(deps, 'DELETE', ticketPath(id))
      if (answer.status !== 204) throw refusal(answer, id)
    },
  }
}

async function readTokenFile(file: string): Promise<string | null> {
  try {
    const token = (await readFile(file, 'utf8')).trim()
    return token === '' ? null : token
  } catch {
    return null
  }
}

export function localClientDeps(env: NodeJS.ProcessEnv): TicketClientDeps {
  const stateDir = env.MEERKAT_STATE_DIR ?? path.join(os.homedir(), '.local', 'state', 'meerkat')
  const tokenPath = path.join(stateDir, 'token')
  return {
    port: Number(env.MEERKAT_PORT ?? DEFAULT_PORT),
    readToken: () => readTokenFile(tokenPath),
    tokenPath,
  }
}
