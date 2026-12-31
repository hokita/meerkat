import { describe, expect, it, vi } from 'vitest'
import type { ProjectCard } from '../shared/projects'
import { canMove, moveCard } from './ticketsApi'

function card(overrides: Partial<ProjectCard> = {}): ProjectCard {
  return {
    id: 'session:t3',
    title: 'Fix the map',
    stage: 'dev',
    repo: 'lynx',
    pill: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: {
      address: 't3',
      name: 'lynx-fix',
      status: 'working',
      since: 0,
      sinceIsLowerBound: false,
    },
    ticket: null,
    link: null,
    date: null,
    ...overrides,
  }
}

function env(status = 200, body: unknown = {}) {
  const fetch = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  )
  return { fetch, token: () => 'tok' }
}

describe('canMove', () => {
  it('moves tickets and worker cards only', () => {
    expect(canMove(card({ ticket: 'k1' }))).toBe(true)
    expect(canMove(card())).toBe(true)
    expect(canMove(card({ worker: null }))).toBe(false)
  })
})

describe('moveCard', () => {
  it('moves a ticket with a PATCH', async () => {
    const e = env()

    expect(await moveCard(card({ ticket: 'k1', id: 'ticket:k1' }), 'review', e)).toBeNull()
    expect(e.fetch).toHaveBeenCalledWith('/api/tickets/k1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': 'tok' },
      body: JSON.stringify({ status: 'review' }),
    })
  })

  it('pins a worker card under its worker name, since the session title stays off the tailnet', async () => {
    const e = env(201)

    expect(await moveCard(card(), 'test', e)).toBeNull()
    expect(e.fetch).toHaveBeenCalledWith('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': 'tok' },
      body: JSON.stringify({
        title: 'lynx-fix',
        project: 'lynx',
        session: 'lynx-fix',
        status: 'test',
      }),
    })
  })

  it('pins a task card under its task title', async () => {
    const e = env(201)

    await moveCard(card({ id: 'task:0:lynx', title: 'Add search' }), 'review', e)

    expect(e.fetch).toHaveBeenCalledWith(
      '/api/tickets',
      expect.objectContaining({
        body: JSON.stringify({
          title: 'Add search',
          project: 'lynx',
          session: 'lynx-fix',
          status: 'review',
        }),
      })
    )
  })

  it('says why a move failed', async () => {
    expect(
      await moveCard(
        card(),
        'test',
        env(400, { error: 'invalid', message: 'title must not be empty' })
      )
    ).toBe('Could not move Fix the map: title must not be empty')
    expect(
      await moveCard(card({ ticket: 'k1' }), 'done', env(503, { error: 'store_invalid' }))
    ).toBe('Could not move Fix the map: Meerkat answered 503')
    const offline = { fetch: vi.fn().mockRejectedValue(new Error('down')), token: () => 'tok' }
    expect(await moveCard(card({ ticket: 'k1' }), 'done', offline)).toBe(
      'Could not move Fix the map: Meerkat is not reachable'
    )
  })
})
