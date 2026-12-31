import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WaitingFields } from '../../shared/waiting.js'
import { createWaitingStore } from './store.js'

const NOW = Date.parse('2026-12-31T03:00:00Z')
const FIELDS: WaitingFields = {
  title: 'Pick a host',
  project: 'gecko',
  options: ['Cloud Run', 'Fly'],
  recommendation: null,
  impact: null,
  detail: null,
  ticket: null,
  link: null,
}

let dir: string
let path: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-waiting-'))
  path = join(dir, 'state', 'waiting-items.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function store() {
  let now = NOW
  const waiting = createWaitingStore({ path, now: () => now })
  await waiting.load()
  return { waiting, later: () => (now += 60_000) }
}

function draft(change: { n?: number; since?: string; title?: string } = {}) {
  return {
    fields: { ...FIELDS, title: change.title ?? FIELDS.title },
    n: change.n ?? null,
    since: change.since ?? null,
  }
}

describe('createWaitingStore', () => {
  it('starts empty with number 1 next', async () => {
    const { waiting } = await store()
    expect(waiting.current()).toEqual({ state: 'ok', items: [], next: 1, changedAt: NOW })
  })

  it('gives each new item the next number and dates it today', async () => {
    const { waiting } = await store()
    const first = await waiting.add(draft())
    const second = await waiting.add(draft({ title: 'Second' }))

    expect(first).toEqual({
      ok: true,
      item: {
        n: 1,
        ...FIELDS,
        since: '2026-12-31',
        status: 'open',
        closedAt: null,
        createdAt: '2026-12-31T03:00:00.000Z',
        updatedAt: '2026-12-31T03:00:00.000Z',
      },
    })
    expect(second).toMatchObject({ ok: true, item: { n: 2 } })
  })

  it('gives concurrent creates different numbers', async () => {
    const { waiting } = await store()
    const made = await Promise.all([
      waiting.add(draft()),
      waiting.add(draft()),
      waiting.add(draft()),
    ])
    expect(made.map((each) => (each.ok ? each.item.n : 0))).toEqual([1, 2, 3])
  })

  it('takes a chosen number at or above the next one and moves past it', async () => {
    const { waiting } = await store()
    await waiting.add(draft({ n: 30, since: '2026-12-29' }))

    const below = await waiting.add(draft({ n: 3 }))
    const after = await waiting.add(draft())

    expect(below).toEqual({ ok: false, error: 'number_taken', next: 31 })
    expect(after).toMatchObject({ ok: true, item: { n: 31 } })
    expect(waiting.current()).toMatchObject({ items: [{ n: 30, since: '2026-12-29' }, { n: 31 }] })
  })

  it('moves the next number up and never down', async () => {
    const { waiting } = await store()
    expect(await waiting.moveNext(82)).toEqual({ ok: true, next: 82 })
    expect(await waiting.moveNext(60)).toEqual({ ok: false, error: 'number_taken', next: 82 })
    expect(await waiting.add(draft())).toMatchObject({ ok: true, item: { n: 82 } })
  })

  it('updates, closes and reopens an item and keeps the closed record', async () => {
    const { waiting, later } = await store()
    await waiting.add(draft())
    later()

    const updated = await waiting.update(1, { impact: 'Deploy waits' })
    const closed = await waiting.update(1, { status: 'closed' })
    const missing = await waiting.update(9, { impact: 'x' })

    expect(updated).toMatchObject({ ok: true, item: { impact: 'Deploy waits', status: 'open' } })
    expect(closed).toMatchObject({
      ok: true,
      item: { status: 'closed', closedAt: '2026-12-31T03:01:00.000Z' },
    })
    expect(missing).toEqual({ ok: false, error: 'not_found' })
    expect(await waiting.update(1, { status: 'open' })).toMatchObject({
      item: { status: 'open', closedAt: null },
    })
  })

  it('keeps items and the next number in a private file', async () => {
    const { waiting } = await store()
    await waiting.add(draft())
    await waiting.update(1, { status: 'closed' })

    const reread = createWaitingStore({ path, now: () => NOW })
    await reread.load()

    expect(reread.current()).toMatchObject({ items: [{ n: 1, status: 'closed' }], next: 2 })
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ next: 2 })
  })

  it('reloads a store whose numbers are used up and refuses more items', async () => {
    const { waiting } = await store()
    await waiting.add(draft({ n: 999_999_999 }))

    const reread = createWaitingStore({ path, now: () => NOW })
    await reread.load()

    expect(reread.current()).toMatchObject({ state: 'ok', next: 1_000_000_000 })
    expect(await reread.add(draft())).toEqual({
      ok: false,
      error: 'number_taken',
      next: 1_000_000_000,
    })
  })

  it('refuses writes while the file is broken', async () => {
    const broken = join(dir, 'w.json')
    await writeFile(broken, '{"next": 0, "items": []}')
    const waiting = createWaitingStore({ path: broken, now: () => NOW })
    await waiting.load()

    expect(waiting.current()).toMatchObject({
      state: 'invalid',
      error: 'next must be a positive whole number',
    })
    expect(await waiting.add(draft())).toEqual({ ok: false, error: 'store_invalid' })
  })
})
