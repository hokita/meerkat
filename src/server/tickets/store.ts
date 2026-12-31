import { isRecord } from '../../shared/guards.js'
import type { Ticket, TicketFields } from '../../shared/tickets.js'
import type { Subscribe } from '../changes.js'
import { createSavedFile, parseJson, type Edit } from '../saved-file.js'
import { parseStoredTicket } from './fields.js'

type TicketReading =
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

const ID_PREFIX = 'k'
const NOT_FOUND: { answer: { ok: false; error: 'not_found' } } = {
  answer: { ok: false, error: 'not_found' },
}

function parseSaved(text: string): Saved | string {
  const json = parseJson(text)
  if (typeof json === 'string') return json
  const body = json.value
  if (!isRecord(body) || !Array.isArray(body.tickets)) return 'tickets must be a list'
  if (typeof body.next !== 'number' || !Number.isInteger(body.next) || body.next < 1) {
    return 'next must be a positive whole number'
  }
  const tickets = body.tickets.map(parseStoredTicket)
  const bad = tickets.findIndex((ticket) => ticket === null)
  if (bad >= 0) return `ticket ${bad + 1} is malformed`
  return { next: body.next, tickets: tickets.filter((ticket) => ticket !== null) }
}

export function createTicketStore({ path, now }: { path: string; now: () => number }): TicketStore {
  const file = createSavedFile<Saved>({
    path,
    now,
    empty: { next: 1, tickets: [] },
    parse: parseSaved,
  })
  const stamp = (): string => new Date(now()).toISOString()

  return {
    onChange: file.onChange,
    load: file.load,
    reloadIfInvalid: file.reloadIfInvalid,
    current() {
      const reading = file.reading()
      return reading.state === 'ok'
        ? { state: 'ok', tickets: reading.saved.tickets, changedAt: reading.changedAt }
        : { state: 'invalid', error: reading.error, tickets: reading.saved.tickets }
    },
    add(fields) {
      return file.edit((saved): Edit<Saved, TicketWrite> => {
        const at = stamp()
        const ticket = { id: `${ID_PREFIX}${saved.next}`, ...fields, createdAt: at, updatedAt: at }
        return {
          save: { next: saved.next + 1, tickets: [...saved.tickets, ticket] },
          answer: { ok: true, ticket },
        }
      })
    },
    update(id, change) {
      return file.edit((saved): Edit<Saved, TicketWrite> => {
        const found = saved.tickets.find((ticket) => ticket.id === id)
        if (found === undefined) return NOT_FOUND
        const ticket = { ...found, ...change, updatedAt: stamp() }
        const tickets = saved.tickets.map((each) => (each.id === id ? ticket : each))
        return { save: { ...saved, tickets }, answer: { ok: true, ticket } }
      })
    },
    remove(id) {
      return file.edit((saved): Edit<Saved, TicketRemoval> => {
        if (!saved.tickets.some((ticket) => ticket.id === id)) return NOT_FOUND
        const tickets = saved.tickets.filter((ticket) => ticket.id !== id)
        return { save: { ...saved, tickets }, answer: { ok: true } }
      })
    },
  }
}
