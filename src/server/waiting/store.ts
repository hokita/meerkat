import { isRecord } from '../../shared/guards.js'
import type { WaitingChange, WaitingItem } from '../../shared/waiting.js'
import type { Subscribe } from '../changes.js'
import { createSavedFile, parseJson, type Edit } from '../saved-file.js'
import { isNextNumber, isWaitingNumber, parseStoredWaiting, type NewWaiting } from './fields.js'

type WaitingReading =
  | { state: 'ok'; items: WaitingItem[]; next: number; changedAt: number }
  | { state: 'invalid'; error: string; items: WaitingItem[]; next: number }

type Refusal =
  | { ok: false; error: 'store_invalid' | 'not_found' }
  | { ok: false; error: 'number_taken'; next: number }

export type WaitingWrite = { ok: true; item: WaitingItem } | Refusal

type NextMove = { ok: true; next: number } | Refusal

export interface WaitingStore {
  load(): Promise<void>
  reloadIfInvalid(): Promise<void>
  current(): WaitingReading
  add(draft: NewWaiting): Promise<WaitingWrite>
  update(n: number, change: WaitingChange): Promise<WaitingWrite>
  moveNext(next: number): Promise<NextMove>
  onChange: Subscribe
}

interface Saved {
  next: number
  items: WaitingItem[]
}

function parseSaved(text: string): Saved | string {
  const json = parseJson(text)
  if (typeof json === 'string') return json
  const body = json.value
  if (!isRecord(body) || !Array.isArray(body.items)) return 'items must be a list'
  if (!isNextNumber(body.next)) return 'next must be a positive whole number'
  const items = body.items.map(parseStoredWaiting)
  const bad = items.findIndex((item) => item === null)
  if (bad >= 0) return `item ${bad + 1} is malformed`
  return { next: body.next, items: items.filter((item) => item !== null) }
}

function localDate(ms: number): string {
  const day = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

function taken(next: number): { answer: Refusal } {
  return { answer: { ok: false, error: 'number_taken', next } }
}

export function createWaitingStore({
  path,
  now,
}: {
  path: string
  now: () => number
}): WaitingStore {
  const file = createSavedFile<Saved>({
    path,
    now,
    empty: { next: 1, items: [] },
    parse: parseSaved,
  })
  const stamp = (): string => new Date(now()).toISOString()

  function closing(item: WaitingItem, change: WaitingChange): string | null {
    if (change.status === undefined || change.status === item.status) return item.closedAt
    return change.status === 'closed' ? stamp() : null
  }

  return {
    onChange: file.onChange,
    load: file.load,
    reloadIfInvalid: file.reloadIfInvalid,
    current() {
      const reading = file.reading()
      const { items, next } = reading.saved
      return reading.state === 'ok'
        ? { state: 'ok', items, next, changedAt: reading.changedAt }
        : { state: 'invalid', error: reading.error, items, next }
    },
    add({ fields, since, n }) {
      return file.edit((saved): Edit<Saved, WaitingWrite> => {
        const number = n ?? saved.next
        if (number < saved.next || !isWaitingNumber(number)) return taken(saved.next)
        const at = stamp()
        const item: WaitingItem = {
          n: number,
          ...fields,
          since: since ?? localDate(now()),
          status: 'open',
          closedAt: null,
          createdAt: at,
          updatedAt: at,
        }
        return {
          save: { next: number + 1, items: [...saved.items, item] },
          answer: { ok: true, item },
        }
      })
    },
    update(n, change) {
      return file.edit((saved): Edit<Saved, WaitingWrite> => {
        const found = saved.items.find((item) => item.n === n)
        if (found === undefined) return { answer: { ok: false, error: 'not_found' } }
        const item = { ...found, ...change, closedAt: closing(found, change), updatedAt: stamp() }
        const items = saved.items.map((each) => (each.n === n ? item : each))
        return { save: { ...saved, items }, answer: { ok: true, item } }
      })
    },
    moveNext(next) {
      return file.edit((saved): Edit<Saved, NextMove> => {
        if (next < saved.next) return taken(saved.next)
        return { save: { ...saved, next }, answer: { ok: true, next } }
      })
    },
  }
}
