import { mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TicketFields } from '../../shared/tickets.js'
import { createTicketStore } from './store.js'

const NOW = Date.parse('2026-12-31T01:00:00Z')
const FIELDS: TicketFields = {
  title: 'Stage lanes',
  project: 'meerkat',
  status: 'todo',
  session: 't7b',
  link: null,
}

let dir: string
let path: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-tickets-'))
  path = join(dir, 'state', 'tickets.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function store() {
  let now = NOW
  const tickets = createTicketStore({ path, now: () => now })
  return { tickets, later: () => (now += 60_000) }
}

describe('createTicketStore', () => {
  it('starts empty when the file does not exist yet', async () => {
    const { tickets } = store()
    await tickets.load()
    expect(tickets.current()).toEqual({ state: 'ok', tickets: [], changedAt: NOW })
  })

  it('adds tickets with short ids and keeps them in the file', async () => {
    const { tickets } = store()
    await tickets.load()
    const first = await tickets.add(FIELDS)
    const second = await tickets.add({ ...FIELDS, title: 'Second' })

    expect(first).toEqual({
      ok: true,
      ticket: {
        id: 'k1',
        ...FIELDS,
        createdAt: '2026-12-31T01:00:00.000Z',
        updatedAt: '2026-12-31T01:00:00.000Z',
      },
    })
    expect(second).toMatchObject({ ok: true, ticket: { id: 'k2' } })
    const reread = createTicketStore({ path, now: () => NOW })
    await reread.load()
    expect(reread.current()).toMatchObject({ state: 'ok', tickets: [{ id: 'k1' }, { id: 'k2' }] })
    expect((await stat(path)).mode & 0o777).toBe(0o600)
  })

  it('changes and removes a ticket, never reusing an id', async () => {
    const { tickets, later } = store()
    await tickets.load()
    await tickets.add(FIELDS)
    later()
    const moved = await tickets.update('k1', { status: 'review' })
    expect(moved).toMatchObject({
      ok: true,
      ticket: {
        status: 'review',
        updatedAt: '2026-12-31T01:01:00.000Z',
        createdAt: '2026-12-31T01:00:00.000Z',
      },
    })
    expect(await tickets.remove('k1')).toEqual({ ok: true })
    expect(await tickets.add(FIELDS)).toMatchObject({ ticket: { id: 'k2' } })
    expect(await tickets.update('k1', { status: 'done' })).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(await tickets.remove('k9')).toEqual({ ok: false, error: 'not_found' })
  })

  it('tells listeners after each write, and not after a refused one', async () => {
    const { tickets } = store()
    await tickets.load()
    let told = 0
    const stop = tickets.onChange(() => (told += 1))

    const added = await tickets.add(FIELDS)
    if (!added.ok) throw new Error('add failed')
    await tickets.update(added.ticket.id, { status: 'dev' })
    await tickets.update('k99', { status: 'dev' })
    await tickets.remove(added.ticket.id)
    stop()
    await tickets.add(FIELDS)

    expect(told).toBe(3)
  })

  it('leaves no temporary files behind', async () => {
    const { tickets } = store()
    await tickets.load()
    await Promise.all([tickets.add(FIELDS), tickets.add(FIELDS), tickets.add(FIELDS)])
    expect(await readdir(join(dir, 'state'))).toEqual(['tickets.json'])
    const saved: unknown = JSON.parse(await readFile(path, 'utf8'))
    expect(saved).toMatchObject({ next: 4 })
  })

  it('keeps a broken file as it is and refuses writes', async () => {
    const { tickets } = store()
    await tickets.load()
    await tickets.add(FIELDS)
    await writeFile(path, '{"tickets": [')
    await tickets.load()

    expect(tickets.current()).toMatchObject({ state: 'invalid', tickets: [{ id: 'k1' }] })
    expect(await tickets.add(FIELDS)).toEqual({ ok: false, error: 'store_invalid' })
    expect(await readFile(path, 'utf8')).toBe('{"tickets": [')
  })

  it('dates the tickets by the last read or write, not by when they are asked for', async () => {
    const { tickets, later } = store()
    await tickets.load()
    later()
    expect(tickets.current()).toMatchObject({ changedAt: NOW })

    await tickets.add(FIELDS)
    expect(tickets.current()).toMatchObject({ changedAt: NOW + 60_000 })
  })

  it('dates a file it loads by when the file was last written', async () => {
    const { tickets } = store()
    await tickets.load()
    await tickets.add(FIELDS)
    await utimes(path, 1000, 1000)

    await tickets.load()

    expect(tickets.current()).toMatchObject({ state: 'ok', changedAt: 1_000_000 })
  })

  it('takes a repaired file back on the next load', async () => {
    const { tickets } = store()
    await tickets.load()
    await tickets.add(FIELDS)
    const good = await readFile(path, 'utf8')
    await writeFile(path, 'nope')
    await tickets.load()
    await writeFile(path, good)

    await tickets.reloadIfInvalid()

    expect(tickets.current()).toMatchObject({ state: 'ok', tickets: [{ id: 'k1' }] })
    expect(await tickets.add(FIELDS)).toMatchObject({ ok: true, ticket: { id: 'k2' } })
  })

  it('refuses a file whose tickets are malformed', async () => {
    await writeFile(join(dir, 'x.json'), '')
    const broken = join(dir, 'x.json')
    await writeFile(broken, JSON.stringify({ next: 2, tickets: [{ id: 'k1', title: 3 }] }))
    const tickets = createTicketStore({ path: broken, now: () => NOW })
    await tickets.load()
    expect(tickets.current()).toMatchObject({ state: 'invalid', tickets: [] })
  })
})
