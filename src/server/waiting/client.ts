import { isRecord } from '../../shared/guards.js'
import type { WaitingChange, WaitingItem } from '../../shared/waiting.js'
import {
  MeerkatClientError,
  refusal,
  request,
  type Answer,
  type LocalApiDeps,
} from '../local-api.js'
import { parseStoredWaiting } from './fields.js'

export interface WaitingDraft {
  title: string
  project?: string | null
  ticket?: string | null
  options?: string[] | null
  recommendation?: string | null
  impact?: string | null
  detail?: string | null
  link?: string | null
  since?: string
  n?: number
}

type WaitingList = 'open' | 'closed' | 'all'

export interface WaitingClient {
  list(status: WaitingList): Promise<WaitingItem[]>
  add(draft: WaitingDraft): Promise<WaitingItem>
  update(n: number, change: WaitingChange): Promise<WaitingItem>
  moveNext(next: number): Promise<number>
}

const STORE = 'waiting items'
const ROUTE = '/api/waiting'

function itemOf(answer: Answer): WaitingItem {
  const item = isRecord(answer.body) ? parseStoredWaiting(answer.body.item) : null
  if (item === null) throw new MeerkatClientError('Meerkat sent no waiting item')
  return item
}

function itemsOf(answer: Answer): WaitingItem[] {
  const list = isRecord(answer.body) ? answer.body.items : null
  if (!Array.isArray(list)) throw new MeerkatClientError('Meerkat sent no waiting items')
  const items = list.map(parseStoredWaiting).filter((item) => item !== null)
  if (items.length !== list.length) throw new MeerkatClientError('Meerkat sent a broken item')
  return items
}

export function createWaitingClient(deps: LocalApiDeps): WaitingClient {
  return {
    async list(status) {
      const answer = await request(deps, 'GET', `${ROUTE}?status=${status}`)
      if (answer.status !== 200) throw refusal(answer, STORE, null)
      return itemsOf(answer)
    },
    async add(draft) {
      const answer = await request(deps, 'POST', ROUTE, draft)
      if (answer.status !== 201) throw refusal(answer, STORE, null)
      return itemOf(answer)
    },
    async update(n, change) {
      const answer = await request(deps, 'PATCH', `${ROUTE}/${n}`, change)
      if (answer.status !== 200) throw refusal(answer, STORE, `no waiting item ${n}`)
      return itemOf(answer)
    },
    async moveNext(next) {
      const answer = await request(deps, 'POST', `${ROUTE}/next`, { next })
      const moved = isRecord(answer.body) ? answer.body.next : null
      if (answer.status !== 200 || typeof moved !== 'number') throw refusal(answer, STORE, null)
      return moved
    },
  }
}
