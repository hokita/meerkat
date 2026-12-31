import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups, type Harness } from '../../test-support/http-harness.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

function write(
  h: Harness,
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
) {
  return get(h, path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': h.token, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe('the tickets API', () => {
  it('creates a ticket from the command line with the token and no Origin', async () => {
    const h = await harness()

    const reply = await write(h, 'POST', '/api/tickets', { title: 'Lanes', project: 'meerkat' })

    expect(reply.status).toBe(201)
    expect(JSON.parse(reply.body)).toEqual({
      ticket: {
        id: 'k1',
        title: 'Lanes',
        project: 'meerkat',
        status: 'todo',
        session: null,
        link: null,
        createdAt: '2026-12-31T00:00:00.000Z',
        updatedAt: '2026-12-31T00:00:00.000Z',
      },
    })
    expect(h.tickets.current()).toMatchObject({ tickets: [{ id: 'k1' }] })
  })

  it('creates a ticket from its own page', async () => {
    const h = await harness()
    const origin = `http://localhost:${h.port}`

    const reply = await write(h, 'POST', '/api/tickets', { title: 'Lanes' }, { Origin: origin })

    expect(reply.status).toBe(201)
  })

  it('moves, lists and removes a ticket', async () => {
    const h = await harness()
    await write(h, 'POST', '/api/tickets', { title: 'Lanes' })

    const moved = await write(h, 'PATCH', '/api/tickets/k1', { status: 'review' })
    const listed = await get(h, '/api/tickets')
    const removed = await write(h, 'DELETE', '/api/tickets/k1', undefined)

    expect(moved.status).toBe(200)
    expect(JSON.parse(moved.body)).toMatchObject({ ticket: { id: 'k1', status: 'review' } })
    expect(JSON.parse(listed.body)).toMatchObject({ tickets: [{ id: 'k1', status: 'review' }] })
    expect(removed.status).toBe(204)
    expect(h.tickets.current()).toMatchObject({ state: 'ok', tickets: [] })
  })

  it('says which field is wrong and which ticket is unknown', async () => {
    const h = await harness()

    const bad = await write(h, 'POST', '/api/tickets', { title: 'x', status: 'shipping' })
    const unknown = await write(h, 'PATCH', '/api/tickets/k9', { status: 'done' })
    const gone = await write(h, 'DELETE', '/api/tickets/k9', undefined)
    const notJson = await get(h, '/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': h.token },
      body: '{',
    })

    expect(bad.status).toBe(400)
    expect(JSON.parse(bad.body)).toEqual({
      error: 'invalid',
      message: 'status must be one of todo, dev, test, review, pre-deploy, deploying, done',
    })
    expect(unknown.status).toBe(404)
    expect(gone.status).toBe(404)
    expect(notJson.status).toBe(400)
  })

  it.each([
    ['no token', { 'X-Meerkat-Token': '' }, 403],
    ['a wrong token', { 'X-Meerkat-Token': 'nope' }, 403],
    ['another website', { Origin: 'https://evil.example' }, 403],
    ['a cross-site fetch', { 'Sec-Fetch-Site': 'cross-site' }, 403],
    ['a form post', { 'Content-Type': 'text/plain' }, 415],
  ])('refuses a write with %s', async (_, headers, status) => {
    const h = await harness()

    const reply = await write(h, 'POST', '/api/tickets', { title: 'x' }, headers)

    expect(reply.status).toBe(status)
    expect(h.tickets.current()).toMatchObject({ state: 'ok', tickets: [] })
  })

  it('refuses writes while the tickets file is broken', async () => {
    const h = await harness()
    await write(h, 'POST', '/api/tickets', { title: 'x' })
    await writeFile(join(h.staticParent, 'state', 'tickets.json'), 'nope')
    await h.tickets.load()

    const reply = await write(h, 'POST', '/api/tickets', { title: 'x' })

    expect(reply.status).toBe(503)
  })

  it('refuses every tickets request on the tailnet', async () => {
    const h = await harness({ remoteHost: TAILNET })
    const host = `${TAILNET}:${h.port}`

    for (const [method, path] of [
      ['GET', '/api/tickets'],
      ['POST', '/api/tickets'],
      ['PATCH', '/api/tickets/k1'],
      ['DELETE', '/api/tickets/k1'],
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
