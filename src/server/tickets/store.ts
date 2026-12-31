import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isRecord } from '../../shared/guards.js'
import type { Ticket, TicketFields } from '../../shared/tickets.js'
import { createChanges, type Subscribe } from '../changes.js'
import { parseNewTicket } from './fields.js'

export type TicketReading =
  | { state: 'ok'; tickets: Ticket[]; changedAt: number }
  | { state: 'invalid'; error: string; tickets: Ticket[] }

type TicketWrite =
  { ok: true; ticket: Ticket } | { ok: false; error: 'not_found' | 'store_invalid' }

type TicketRemoval = { ok: true } | { ok: false; error: 'not_found' | 'store_invalid' }

export interface TicketStore {
  load(): Promise<void>
  reloadIfInvalid(): Promise<void>
  current(): TicketReading
  add(fields: TicketFields): Promise<TicketWrite>
  update(id: string, change: Partial<TicketFields>): Promise<TicketWrite>
  remove(id: string): Promise<TicketRemoval>
  onChange: Subscribe
}

interface Saved {
  next: number
  tickets: Ticket[]
}

const FILE_MODE = 0o600
const DIR_MODE = 0o700
const ID_PREFIX = 'k'

function isFileMissing(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT'
}

function ticketOf(value: unknown): Ticket | null {
  if (!isRecord(value)) return null
  const { id, createdAt, updatedAt, ...rest } = value
  const fields = parseNewTicket(rest)
  if (!fields.ok || typeof id !== 'string') return null
  if (typeof createdAt !== 'string' || typeof updatedAt !== 'string') return null
  return { id, ...fields.value, createdAt, updatedAt }
}

function parseSaved(text: string): Saved | string {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch (error) {
    return error instanceof Error ? error.message : 'not JSON'
  }
  if (!isRecord(body) || !Array.isArray(body.tickets)) return 'tickets must be a list'
  if (typeof body.next !== 'number' || !Number.isInteger(body.next) || body.next < 1) {
    return 'next must be a positive whole number'
  }
  const tickets = body.tickets.map(ticketOf)
  const bad = tickets.findIndex((ticket) => ticket === null)
  if (bad >= 0) return `ticket ${bad + 1} is malformed`
  return { next: body.next, tickets: tickets.filter((ticket) => ticket !== null) }
}

export function createTicketStore({ path, now }: { path: string; now: () => number }): TicketStore {
  let saved: Saved = { next: 1, tickets: [] }
  let problem: string | null = null
  let changedAt = 0
  let queue: Promise<unknown> = Promise.resolve()
  const changes = createChanges()

  async function persist(next: Saved): Promise<void> {
    await mkdir(dirname(path), { recursive: true, mode: DIR_MODE })
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: FILE_MODE })
    await rename(temporary, path)
    saved = next
    changedAt = now()
    changes.notify()
  }

  function serial<T>(write: () => Promise<T>): Promise<T> {
    const result = queue.then(write)
    queue = result.catch(() => undefined)
    return result
  }

  function stamp(): string {
    return new Date(now()).toISOString()
  }

  async function load(): Promise<void> {
    let text: string
    let writtenAt: number
    try {
      text = await readFile(path, 'utf8')
      writtenAt = (await stat(path)).mtimeMs
    } catch (error) {
      if (!isFileMissing(error)) throw error
      problem = null
      changedAt = now()
      return
    }
    const parsed = parseSaved(text)
    if (typeof parsed === 'string') {
      problem = parsed
      return
    }
    problem = null
    saved = parsed
    changedAt = writtenAt
  }

  return {
    onChange: changes.subscribe,
    load: () => serial(load),
    reloadIfInvalid: () => serial(async () => (problem === null ? undefined : load())),
    current() {
      return problem === null
        ? { state: 'ok', tickets: saved.tickets, changedAt }
        : { state: 'invalid', error: problem, tickets: saved.tickets }
    },
    add(fields) {
      return serial(async (): Promise<TicketWrite> => {
        if (problem !== null) return { ok: false, error: 'store_invalid' }
        const at = stamp()
        const ticket = { id: `${ID_PREFIX}${saved.next}`, ...fields, createdAt: at, updatedAt: at }
        await persist({ next: saved.next + 1, tickets: [...saved.tickets, ticket] })
        return { ok: true, ticket }
      })
    },
    update(id, change) {
      return serial(async (): Promise<TicketWrite> => {
        if (problem !== null) return { ok: false, error: 'store_invalid' }
        const found = saved.tickets.find((ticket) => ticket.id === id)
        if (found === undefined) return { ok: false, error: 'not_found' }
        const ticket = { ...found, ...change, updatedAt: stamp() }
        const tickets = saved.tickets.map((each) => (each.id === id ? ticket : each))
        await persist({ ...saved, tickets })
        return { ok: true, ticket }
      })
    },
    remove(id) {
      return serial(async (): Promise<TicketRemoval> => {
        if (problem !== null) return { ok: false, error: 'store_invalid' }
        if (!saved.tickets.some((ticket) => ticket.id === id))
          return { ok: false, error: 'not_found' }
        await persist({ ...saved, tickets: saved.tickets.filter((ticket) => ticket.id !== id) })
        return { ok: true }
      })
    },
  }
}
