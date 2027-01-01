import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectCard, ProjectsView } from '../shared/projects.js'
import {
  emptyBoard,
  get,
  harness,
  openStream,
  runCleanups,
} from '../../test-support/http-harness.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

function card(overrides: Partial<ProjectCard> = {}): ProjectCard {
  return {
    id: 'session:t7',
    title: 'Reading ~/secret-notes.txt',
    stage: 'dev',
    repo: 'lynx',
    pill: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: {
      address: 't7',
      name: 'lynx-search',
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

function view(cards: ProjectCard[]): ProjectsView {
  return { waiting: [], cards, projects: ['lynx'], hidden: [], herdr: 'connected', sources: [] }
}

function event(projects: ProjectsView): string {
  return `event: projects\ndata: ${JSON.stringify(projects)}\n\n`
}

describe('GET /api/projects/events', () => {
  it('sends the view at once and again whenever it changes, without a reload', async () => {
    let current = view([card()])
    const h = await harness({ projects: () => current, projectsTickMs: 10 })
    const stream = await openStream(h, '/api/projects/events')

    expect(stream.res.headers['content-type']).toBe('text/event-stream; charset=utf-8')
    const first = await stream.until('event: projects')
    expect(first.startsWith('retry: 2000\n')).toBe(true)
    expect(first).toContain(event(current))

    current = view([card({ stage: 'review' })])
    expect(await stream.until('"stage":"review"')).toContain(event(current))
  })

  it('sends nothing while the view stays the same', async () => {
    const h = await harness({ projects: view([card()]), projectsTickMs: 5 })
    const stream = await openStream(h, '/api/projects/events')
    await stream.until('event: projects')
    await new Promise((resolve) => setTimeout(resolve, 60))

    expect(stream.text().split('event: projects').length - 1).toBe(1)
  })

  it('sends at once when Herdr changes', async () => {
    let current = view([card()])
    const h = await harness({ projects: () => current, projectsTickMs: 60_000 })
    const stream = await openStream(h, '/api/projects/events')
    await stream.until('event: projects')

    current = view([card({ stage: 'test' })])
    h.stub.emit({ herdr: 'connected', board: emptyBoard, workers: [] })

    await stream.until('"stage":"test"')
  })

  it('sends at once when a ticket is written', async () => {
    let current = view([card()])
    const h = await harness({ projects: () => current, projectsTickMs: 60_000 })
    const stream = await openStream(h, '/api/projects/events')
    await stream.until('event: projects')

    current = view([card({ stage: 'done' })])
    await h.tickets.add({ title: 'x', project: null, status: 'done', session: null, link: null })

    await stream.until('"stage":"done"')
  })

  it('sends a ping event the page can see, so it can tell a dead stream', async () => {
    const h = await harness({ projects: view([]), heartbeatMs: 20 })
    const stream = await openStream(h, '/api/projects/events')

    await stream.until('event: ping\ndata: {}\n\n')
  })

  it('stops listening when the page goes away', async () => {
    const h = await harness({ projects: view([]), projectsTickMs: 10 })
    const stream = await openStream(h, '/api/projects/events')
    await stream.until('event: projects')
    expect(h.stub.listeners.size).toBe(1)

    stream.close()

    await expect.poll(() => h.stub.listeners.size).toBe(0)
  })

  it('streams the read-only view on the tailnet, without live session titles', async () => {
    let current = view([card()])
    const h = await harness({ remoteHost: TAILNET, projects: () => current, projectsTickMs: 10 })
    const host = `${TAILNET}:${h.port}`
    const stream = await openStream(h, '/api/projects/events', host)

    await stream.until('event: projects')
    current = view([card({ stage: 'done', title: 'Another secret title' })])
    const text = await stream.until('"stage":"done"')

    expect(text).not.toContain('secret')
    expect(text).toContain('"title":"lynx-search"')
    expect((await get(h, '/api/events', { host })).status).toBe(403)
  })
})
