import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups, type Harness } from '../../test-support/http-harness.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

function write(h: Harness, method: string, path: string, body: unknown) {
  return get(h, path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': h.token },
    body: JSON.stringify(body),
  })
}

function json(reply: { body: string }): unknown {
  return JSON.parse(reply.body)
}

describe('the waiting API', () => {
  it('creates an item with the next number', async () => {
    const h = await harness()

    const reply = await write(h, 'POST', '/api/waiting', {
      title: 'Pick a host',
      project: 'gecko',
      options: ['Cloud Run', 'Fly'],
    })

    expect(reply.status).toBe(201)
    expect(json(reply)).toEqual({
      item: {
        n: 1,
        title: 'Pick a host',
        project: 'gecko',
        options: ['Cloud Run', 'Fly'],
        recommendation: null,
        impact: null,
        detail: null,
        ticket: null,
        link: null,
        since: expect.stringMatching(/^2026-12-3[01]$/),
        status: 'open',
        closedAt: null,
        createdAt: '2026-12-31T00:00:00.000Z',
        updatedAt: '2026-12-31T00:00:00.000Z',
      },
    })
  })

  it('updates, closes and lists items, open ones by default', async () => {
    const h = await harness()
    await write(h, 'POST', '/api/waiting', { title: 'One' })
    await write(h, 'POST', '/api/waiting', { title: 'Two' })

    const updated = await write(h, 'PATCH', '/api/waiting/1', { impact: 'Deploy waits' })
    const closed = await write(h, 'PATCH', '/api/waiting/2', { status: 'closed' })
    const open = await get(h, '/api/waiting')
    const all = await get(h, '/api/waiting?status=all')
    const shut = await get(h, '/api/waiting?status=closed')

    expect(updated.status).toBe(200)
    expect(json(updated)).toMatchObject({ item: { n: 1, impact: 'Deploy waits' } })
    expect(json(closed)).toMatchObject({ item: { n: 2, status: 'closed' } })
    expect(json(open)).toMatchObject({ items: [{ n: 1 }] })
    expect(json(all)).toMatchObject({ items: [{ n: 1 }, { n: 2 }] })
    expect(json(shut)).toMatchObject({ items: [{ n: 2 }] })
  })

  it('keeps numbers going up', async () => {
    const h = await harness()

    const chosen = await write(h, 'POST', '/api/waiting', { title: 'Old', n: 30 })
    const below = await write(h, 'POST', '/api/waiting', { title: 'Older', n: 3 })
    const moved = await write(h, 'POST', '/api/waiting/next', { next: 82 })
    const lower = await write(h, 'POST', '/api/waiting/next', { next: 40 })
    const fresh = await write(h, 'POST', '/api/waiting', { title: 'New' })

    expect(chosen.status).toBe(201)
    expect(below.status).toBe(409)
    expect(json(below)).toEqual({
      error: 'number_taken',
      next: 31,
      message: 'numbers below 31 are taken',
    })
    expect(json(moved)).toEqual({ next: 82 })
    expect(lower.status).toBe(409)
    expect(json(fresh)).toMatchObject({ item: { n: 82 } })
  })

  it('links an item to an existing ticket only, and marks the ticket', async () => {
    const h = await harness()
    await write(h, 'POST', '/api/tickets', { title: 'Lanes' })

    const unknown = await write(h, 'POST', '/api/waiting', { title: 'x', ticket: 'k9' })
    await write(h, 'POST', '/api/waiting', { title: 'Pick', ticket: 'k1' })
    const relink = await write(h, 'PATCH', '/api/waiting/1', { ticket: 'k7' })
    const tickets = await get(h, '/api/tickets')

    expect(unknown.status).toBe(400)
    expect(json(unknown)).toEqual({ error: 'invalid', message: 'no ticket k9' })
    expect(relink.status).toBe(400)
    expect(json(tickets)).toMatchObject({ tickets: [{ id: 'k1', needsYou: true, waiting: [1] }] })
  })

  it('says which field is wrong and which item is unknown', async () => {
    const h = await harness()

    const bad = await write(h, 'POST', '/api/waiting', { title: 'x', options: 'one' })
    const missing = await write(h, 'PATCH', '/api/waiting/9', { impact: 'x' })
    const notNumber = await write(h, 'PATCH', '/api/waiting/k1', { impact: 'x' })
    const badList = await get(h, '/api/waiting?status=shut')
    const inherited = await get(h, '/api/waiting?status=toString')
    const proto = await get(h, '/api/waiting?status=__proto__')

    expect(json(bad)).toEqual({ error: 'invalid', message: 'options must be a list of up to 6' })
    expect(missing.status).toBe(404)
    expect(notNumber.status).toBe(404)
    expect(badList.status).toBe(400)
    expect(inherited.status).toBe(400)
    expect(proto.status).toBe(400)
  })

  it('refuses a write without the token', async () => {
    const h = await harness()

    const reply = await get(h, '/api/waiting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title":"x"}',
    })

    expect(reply.status).toBe(403)
    expect(h.waiting.current()).toMatchObject({ items: [] })
  })

  it('refuses every waiting request on the tailnet', async () => {
    const h = await harness({ remoteHost: TAILNET })
    const host = `${TAILNET}:${h.port}`

    for (const [method, path] of [
      ['GET', '/api/waiting'],
      ['POST', '/api/waiting'],
      ['PATCH', '/api/waiting/1'],
      ['POST', '/api/waiting/next'],
    ] as const) {
      const reply = await get(h, path, {
        method,
        host,
        headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': h.token },
        body: '{"title":"x"}',
      })
      expect(reply.status).toBe(403)
    }
  })
})
