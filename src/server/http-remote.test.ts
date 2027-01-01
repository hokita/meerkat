import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectCard, ProjectsView } from '../shared/projects.js'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

const sessionCard: ProjectCard = {
  id: 'session:t7',
  title: 'Reading ~/secret-notes.txt for the token',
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
}

const unnamedCard: ProjectCard = {
  ...sessionCard,
  id: 'session:t8',
  title: 'Another live title',
  worker: { address: 't8', name: null, status: 'blocked', since: 0, sinceIsLowerBound: false },
}

const taskCard: ProjectCard = { ...sessionCard, id: 'task:0:lynx', title: 'Add search' }

const withSessions: ProjectsView = {
  waiting: [],
  cards: [sessionCard, unnamedCard, taskCard],
  projects: ['lynx'],
  hidden: [],
  herdr: 'connected',
  sources: [],
}

async function remote(projects?: ProjectsView) {
  const h = await harness({ remoteHost: TAILNET, projects })
  return { h, host: `${TAILNET}:${h.port}` }
}

describe('the read-only tailnet listener', () => {
  it('serves the page without a token and marked read-only', async () => {
    const { h, host } = await remote()

    const page = await get(h, '/', { host })

    expect(page.status).toBe(200)
    expect(page.body).toContain('<meta name="meerkat-token" content=""')
    expect(page.body).toContain('<meta name="meerkat-access" content="read-only"')
  })

  it('answers only to its tailnet address', async () => {
    const { h } = await remote()

    expect((await get(h, '/')).status).toBe(421)
    expect((await get(h, '/', { host: `undefined:${h.port}` })).status).toBe(421)
  })

  it('also answers to its MagicDNS name when it has one', async () => {
    const h = await harness({ remoteHost: TAILNET, remoteName: 'mac-1.tail0abc.ts.net' })

    expect(
      (await get(h, '/api/projects', { host: `mac-1.tail0abc.ts.net:${h.port}` })).status
    ).toBe(200)
    expect(
      (await get(h, '/api/projects', { host: `other.tail0abc.ts.net:${h.port}` })).status
    ).toBe(421)
    expect((await get(h, '/api/projects', { host: `${TAILNET}:${h.port}` })).status).toBe(200)
  })

  it('serves the projects view', async () => {
    const { h, host } = await remote()

    expect((await get(h, '/api/projects', { host })).status).toBe(200)
  })

  it('never sends a live session title, naming the worker instead', async () => {
    const { h, host } = await remote(withSessions)

    const reply = await get(h, '/api/projects', { host })

    expect(reply.body).not.toContain('secret-notes')
    expect(reply.body).not.toContain('Another live title')
    const view: unknown = JSON.parse(reply.body)
    expect(view).toMatchObject({
      cards: [{ title: 'lynx-search' }, { title: 't8' }, { title: 'Add search' }],
    })
  })

  it.each(['/api/events', '/api/sessions/t11/output'])('refuses %s', async (path) => {
    const { h, host } = await remote()

    const reply = await get(h, path, { host })

    expect(reply.status).toBe(403)
    expect(reply.body).not.toContain('hello')
  })

  it('refuses replies', async () => {
    const { h, host } = await remote()

    const reply = await get(h, '/api/sessions/t11/reply', {
      method: 'POST',
      host,
      headers: { 'Content-Type': 'application/json', Origin: `http://${host}` },
      body: '{}',
    })

    expect(reply.status).toBe(403)
  })
})

describe('the local listener', () => {
  it('keeps live session titles', async () => {
    const h = await harness({ projects: withSessions })

    expect((await get(h, '/api/projects')).body).toContain('secret-notes')
  })

  it('marks the page as full access and refuses the tailnet Host', async () => {
    const h = await harness()

    expect((await get(h, '/')).body).toContain('<meta name="meerkat-access" content="full"')
    expect((await get(h, '/', { host: `${TAILNET}:${h.port}` })).status).toBe(421)
  })
})
