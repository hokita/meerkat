import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BoardView, Card, HerdrConnection } from '../../shared/types.js'
import type { WorkerFacts } from '../supervisor.js'
import { createTicketStore, type TicketStore } from '../tickets/store.js'
import type { TimelineReading } from '../timeline/source.js'
import { createWaitingStore, type WaitingStore } from '../waiting/store.js'
import type { GithubReading } from './github-source.js'
import type { LocalFacts } from './local-work.js'
import { createProjectsService } from './service.js'

const emptyBoard: BoardView = { waiting: [], done: [], working: [], idle: [] }

const TASKS = [
  '| Date | Agent name | Repo | Workspace | Task | Status | Result |',
  '|---|---|---|---|---|---|---|',
  '| 2026-12-10 | t9 | lynx | lynx-search | Add search | running | |',
  '',
].join('\n')

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-projects-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const NOW = Date.parse('2026-12-22T00:00:00Z')
const NO_FIELDS = {
  project: null,
  options: null,
  recommendation: null,
  impact: null,
  detail: null,
  ticket: null,
  link: null,
}

interface Extras {
  tickets?: TicketStore
  waiting?: WaitingStore
  workers?: WorkerFacts[]
  local?: (address: string) => LocalFacts | null
}

function service(
  board: BoardView = emptyBoard,
  github: GithubReading = { state: 'loading' },
  herdr: HerdrConnection = 'connected',
  timeline: TimelineReading = { state: 'loading', events: new Map() },
  extras: Extras = {}
) {
  const refreshed: WorkerFacts[][] = []
  const projects = createProjectsService({
    orchDir: dir,
    reposRoot: dir,
    projects: ['lynx'],
    herdr: () => ({ herdr, board, workers: extras.workers ?? [] }),
    github: { current: () => github },
    timeline: { current: () => timeline },
    tickets:
      extras.tickets ?? createTicketStore({ path: join(dir, 'tickets.json'), now: () => NOW }),
    waiting:
      extras.waiting ??
      createWaitingStore({ path: join(dir, 'waiting-items.json'), now: () => NOW }),
    local: {
      refresh: async (workers) => {
        refreshed.push([...workers])
      },
      current: extras.local ?? (() => null),
    },
    now: () => NOW,
  })
  return Object.assign(projects, { refreshed })
}

function worker(overrides: Partial<Card> = {}): Card {
  return {
    address: 't9',
    where: null,
    name: 'lynx-search',
    repo: 'lynx',
    title: null,
    status: 'working',
    since: 0,
    sinceIsLowerBound: false,
    progress: null,
    agent: 'claude-code',
    statusEpoch: 0,
    lastReply: null,
    question: null,
    ...overrides,
  }
}

describe('createProjectsService', () => {
  it('reports whether Herdr is reachable, so worker chips can be marked stale', () => {
    expect(service().view().herdr).toBe('connected')
    expect(service(emptyBoard, { state: 'loading' }, 'disconnected').view().herdr).toBe(
      'disconnected'
    )
  })

  it('reports both files as missing before they exist', async () => {
    const tickets = createTicketStore({ path: join(dir, 'tickets.json'), now: () => NOW })
    const waiting = createWaitingStore({ path: join(dir, 'waiting-items.json'), now: () => NOW })
    await tickets.load()
    await waiting.load()
    const projects = service(emptyBoard, undefined, undefined, undefined, { tickets, waiting })

    await projects.refresh()

    expect(projects.view()).toEqual({
      waiting: [],
      cards: [],
      herdr: 'connected',
      sources: [
        { source: 'tasks', state: 'missing', path: join(dir, 'TASKS.md') },
        { source: 'waiting', state: 'missing', path: join(dir, 'WAITING.json') },
        { source: 'tickets', state: 'ok', changedAt: NOW },
        { source: 'github', state: 'loading' },
        { source: 'waitingStore', state: 'ok', changedAt: NOW },
      ],
    })
  })

  it('lists the open items of the waiting store with WAITING.json items it does not hold', async () => {
    await writeFile(
      join(dir, 'WAITING.json'),
      JSON.stringify({
        items: [
          { n: 3, text: 'Sign in' },
          { n: 30, text: 'old' },
        ],
      })
    )
    const waiting = createWaitingStore({ path: join(dir, 'waiting-items.json'), now: () => NOW })
    await waiting.load()
    await waiting.add({ fields: { ...NO_FIELDS, title: 'Add the token' }, n: 30, since: null })
    const projects = service(emptyBoard, undefined, undefined, undefined, { waiting })

    await projects.refresh()

    expect(projects.view().waiting.map(({ n, title }) => [n, title])).toEqual([
      [3, 'Sign in'],
      [30, 'Add the token'],
    ])
  })

  it('builds cards from tickets, WAITING.json and the live sessions, with TASKS.md aliases', async () => {
    await writeFile(join(dir, 'TASKS.md'), TASKS)
    await writeFile(
      join(dir, 'WAITING.json'),
      JSON.stringify({ items: [{ n: 3, text: 'Pick one', task: 't9' }] })
    )
    await utimes(join(dir, 'TASKS.md'), 1000, 1000)
    await utimes(join(dir, 'WAITING.json'), 2000, 2000)
    const projects = service({ ...emptyBoard, working: [worker()] })

    await projects.refresh()
    const view = projects.view()

    expect(view.sources.slice(0, 2)).toEqual([
      { source: 'tasks', state: 'ok', changedAt: 1_000_000 },
      { source: 'waiting', state: 'ok', changedAt: 2_000_000 },
    ])
    expect(view.cards).toMatchObject([
      {
        id: 'session:t9',
        stage: 'review',
        pill: { text: 'no ticket' },
        waiting: [3],
        worker: { address: 't9' },
      },
    ])
  })

  it('reads the git and process facts of every live worker on refresh', async () => {
    const facts: WorkerFacts = { address: 't9', cwd: '/w/lynx', pid: 7, stage: null }
    const projects = service(
      { ...emptyBoard, working: [worker()] },
      undefined,
      undefined,
      undefined,
      {
        workers: [facts],
        local: () => ({
          git: { head: 's', clean: true, pushed: null },
          activity: 'checks',
          kept: false,
        }),
      }
    )

    await projects.refresh()

    expect(projects.refreshed).toEqual([[facts]])
    expect(projects.view().cards).toMatchObject([{ id: 'session:t9', stage: 'test' }])
  })

  it('shows the tickets of projects in scope and says which repos wait on CI', async () => {
    const tickets = createTicketStore({ path: join(dir, 'tickets.json'), now: () => NOW })
    await tickets.load()
    await tickets.add({
      title: 'Lanes',
      project: 'lynx',
      status: 'review',
      session: null,
      link: null,
    })
    await tickets.add({
      title: 'Elsewhere',
      project: 'corgi',
      status: 'review',
      session: null,
      link: null,
    })
    const pushed = (): LocalFacts => ({
      git: { head: 's', clean: true, pushed: 's' },
      activity: null,
      kept: false,
    })
    const projects = service(
      { ...emptyBoard, working: [worker()] },
      undefined,
      undefined,
      undefined,
      {
        tickets,
        local: pushed,
      }
    )

    expect(projects.view().cards.map((card) => [card.id, card.stage])).toEqual([
      ['session:t9', 'test'],
      ['ticket:k1', 'review'],
    ])
    expect(projects.watchedRepos()).toEqual(new Set(['lynx']))
  })

  it('reports a broken tickets file', async () => {
    await writeFile(join(dir, 'tickets.json'), 'nope')
    const tickets = createTicketStore({ path: join(dir, 'tickets.json'), now: () => NOW })
    await tickets.load()
    const projects = service(emptyBoard, undefined, undefined, undefined, { tickets })

    expect(projects.view().sources[2]).toMatchObject({ source: 'tickets', state: 'invalid' })
  })

  it('dates the tickets source by the store, so an unchanged view stays the same', async () => {
    const loadedAt = NOW - 5000
    const tickets = createTicketStore({ path: join(dir, 'tickets.json'), now: () => loadedAt })
    await tickets.load()
    const projects = service(emptyBoard, undefined, undefined, undefined, { tickets })

    expect(projects.view().sources[2]).toEqual({
      source: 'tickets',
      state: 'ok',
      changedAt: loadedAt,
    })
  })

  it('takes a repaired tickets file back on refresh', async () => {
    const path = join(dir, 'tickets.json')
    await writeFile(path, 'nope')
    const tickets = createTicketStore({ path, now: () => NOW })
    await tickets.load()
    const projects = service(emptyBoard, undefined, undefined, undefined, { tickets })
    await writeFile(path, JSON.stringify({ next: 1, tickets: [] }))

    await projects.refresh()

    expect(projects.view().sources[2]).toMatchObject({ source: 'tickets', state: 'ok' })
  })

  it('keeps the last good waiting list and reports the error when WAITING.json breaks', async () => {
    const path = join(dir, 'WAITING.json')
    await writeFile(path, JSON.stringify({ items: [{ n: 3, text: 'Pick one' }] }))
    const projects = service()
    await projects.refresh()

    await writeFile(path, JSON.stringify({ items: [{ n: 3 }] }))
    await projects.refresh()
    const view = projects.view()

    expect(view.waiting.map((item) => item.n)).toEqual([3])
    expect(view.sources[1]).toEqual({
      source: 'waiting',
      state: 'invalid',
      error: 'item 1: text must not be empty',
    })
  })

  it('keeps the last good tasks and reports the error when TASKS.md loses its table', async () => {
    const path = join(dir, 'TASKS.md')
    await writeFile(path, TASKS)
    await writeFile(
      join(dir, 'WAITING.json'),
      JSON.stringify({ items: [{ n: 3, text: 'Pick', task: 'lynx-search' }] })
    )
    const projects = service({ ...emptyBoard, working: [worker({ name: 't9' })] })
    await projects.refresh()

    await writeFile(path, '# Tasks\n\nmid-edit\n')
    await projects.refresh()
    const view = projects.view()

    expect(view.cards.map((card) => [card.id, card.waiting.length])).toEqual([['session:t9', 1]])
    expect(view.sources[0]).toEqual({
      source: 'tasks',
      state: 'invalid',
      error: 'no table with Date, Agent name, Repo, Workspace, Task, Status and Result columns',
    })
  })

  it('files a worker in a git worktree folder under the repo that owns the worktree', async () => {
    const run = promisify(execFile)
    const lynx = join(dir, 'lynx')
    await mkdir(lynx)
    const git = (...args: string[]) =>
      run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: lynx })
    await git('init', '-q', '-b', 'main')
    await git('commit', '-q', '--allow-empty', '-m', 'start')
    await git('worktree', 'add', '-q', join(dir, 'lynx-feature-x'), '-b', 'feature-x')
    const feature = worker({ address: 't5', name: 'feature-x', repo: 'lynx-feature-x' })
    const projects = service({ ...emptyBoard, working: [feature] })

    await projects.refresh()

    expect(projects.view().cards.map((card) => card.repo)).toEqual(['lynx'])
  })

  it('uses the last good GitHub snapshot and reports why GitHub is unreachable', async () => {
    const projects = service(emptyBoard, {
      state: 'unreachable',
      error: 'HTTP 502',
      checkedAt: 77,
      value: {
        repos: [{ name: 'heron', fullName: 'hokita/heron', pushedAt: '2026-12-21T00:00:00Z' }],
        pulls: [],
      },
    })

    await projects.refresh()
    const view = projects.view()

    expect(view.sources[3]).toEqual({
      source: 'github',
      state: 'unreachable',
      error: 'HTTP 502',
      checkedAt: 77,
    })
  })

  it('reports when GitHub was last read', async () => {
    const projects = service(emptyBoard, {
      state: 'ok',
      checkedAt: 88,
      value: { repos: [], pulls: [] },
    })

    await projects.refresh()

    expect(projects.view().sources[3]).toEqual({ source: 'github', state: 'ok', checkedAt: 88 })
  })
})

describe('the timeline view', () => {
  const deploy = {
    id: '3',
    at: '2026-12-21T10:00:00Z',
    workflow: 'Deploy',
    result: 'failed' as const,
    url: 'https://github.com/hokita/heron/actions/runs/3',
    sha: 'c3',
  }

  it('is empty and loading before GitHub and the tasks file are read', () => {
    expect(service().timeline()).toEqual({
      since: '2026-11-22T00:00:00.000Z',
      lanes: [],
      sources: [
        { source: 'tasks', state: 'missing', path: join(dir, 'TASKS.md') },
        { source: 'github', state: 'loading' },
      ],
    })
  })

  it('puts tasks and GitHub events in lanes and says when GitHub was read', async () => {
    await writeFile(join(dir, 'TASKS.md'), TASKS)
    const projects = service(emptyBoard, { state: 'loading' }, 'connected', {
      state: 'ok',
      events: new Map([
        [
          'heron',
          { landings: [], deploys: [deploy], commits: [], pending: [], passed: [], failed: [] },
        ],
      ]),
      checkedAt: 99,
    })

    await projects.refresh()
    const timeline = projects.timeline()

    expect(timeline.lanes).toEqual([
      { repo: 'heron', landings: [], deploys: [deploy], tasks: [] },
      {
        repo: 'lynx',
        landings: [],
        deploys: [],
        tasks: [{ date: '2026-12-10', title: 'Add search', status: 'running', open: true }],
      },
    ])
    expect(timeline.sources[1]).toEqual({ source: 'github', state: 'ok', checkedAt: 99 })
  })

  it('keeps the last events and reports why GitHub is unreachable', () => {
    const timeline = service(emptyBoard, { state: 'loading' }, 'connected', {
      state: 'unreachable',
      events: new Map([
        [
          'heron',
          { landings: [], deploys: [deploy], commits: [], pending: [], passed: [], failed: [] },
        ],
      ]),
      error: 'heron: HTTP 502',
      checkedAt: 55,
    }).timeline()

    expect(timeline.lanes.map((lane) => lane.repo)).toEqual(['heron'])
    expect(timeline.sources[1]).toEqual({
      source: 'github',
      state: 'unreachable',
      error: 'heron: HTTP 502',
      checkedAt: 55,
    })
  })
})

describe('the deploys view', () => {
  const commit = {
    sha: 'c3',
    parents: ['c2'],
    subject: 'Add search',
    at: '2026-12-21T09:00:00Z',
    url: 'https://github.com/hokita/heron/commit/c3',
  }
  const deploy = {
    id: '3',
    at: '2026-12-21T10:00:00Z',
    workflow: 'Deploy',
    result: 'success' as const,
    url: 'https://github.com/hokita/heron/actions/runs/3',
    sha: 'c3',
  }

  it('is empty and loading before GitHub is read', () => {
    expect(service().deploys()).toEqual({
      deploys: [],
      sources: [{ source: 'github', state: 'loading' }],
    })
  })

  it('lists each deploy with the commits it shipped and says when GitHub was read', () => {
    const view = service(emptyBoard, { state: 'loading' }, 'connected', {
      state: 'ok',
      events: new Map([
        [
          'heron',
          {
            landings: [],
            deploys: [deploy],
            commits: [commit],
            pending: [],
            passed: [],
            failed: [],
          },
        ],
      ]),
      checkedAt: 99,
    }).deploys()

    expect(view).toEqual({
      deploys: [
        {
          id: 'heron:3',
          repo: 'heron',
          target: 'Deploy',
          at: '2026-12-21T10:00:00Z',
          result: 'success',
          url: 'https://github.com/hokita/heron/actions/runs/3',
          commits: [
            {
              sha: 'c3',
              subject: 'Add search',
              at: '2026-12-21T09:00:00Z',
              url: 'https://github.com/hokita/heron/commit/c3',
            },
          ],
          gap: 'no-earlier-deploy',
        },
      ],
      sources: [{ source: 'github', state: 'ok', checkedAt: 99 }],
    })
  })
})
