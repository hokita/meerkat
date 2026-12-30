import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BoardView, Card, HerdrConnection } from '../../shared/types.js'
import type { GithubReading } from './github-source.js'
import type { TimelineReading } from '../timeline/source.js'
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

function service(
  board: BoardView = emptyBoard,
  github: GithubReading = { state: 'loading' },
  herdr: HerdrConnection = 'connected',
  timeline: TimelineReading = { state: 'loading', events: new Map() }
) {
  return createProjectsService({
    orchDir: dir,
    reposRoot: dir,
    herdr: () => ({ herdr, board }),
    github: { current: () => github },
    timeline: { current: () => timeline },
    now: () => Date.parse('2026-12-22T00:00:00Z'),
  })
}

describe('createProjectsService', () => {
  it('reports whether Herdr is reachable, so worker chips can be marked stale', () => {
    expect(service().view().herdr).toBe('connected')
    expect(service(emptyBoard, { state: 'loading' }, 'disconnected').view().herdr).toBe(
      'disconnected'
    )
  })

  it('reports both files as missing before they exist', async () => {
    const projects = service()

    await projects.refresh()

    expect(projects.view()).toEqual({
      waiting: [],
      lanes: [],
      quiet: [],
      herdr: 'connected',
      sources: [
        { source: 'tasks', state: 'missing', path: join(dir, 'TASKS.md') },
        { source: 'waiting', state: 'missing', path: join(dir, 'WAITING.json') },
        { source: 'github', state: 'loading' },
      ],
    })
  })

  it('builds lanes from TASKS.md, WAITING.json and the live sessions', async () => {
    await writeFile(join(dir, 'TASKS.md'), TASKS)
    await writeFile(
      join(dir, 'WAITING.json'),
      JSON.stringify({ items: [{ n: 3, text: 'Pick one', task: 't9' }] })
    )
    const board: BoardView = {
      ...emptyBoard,
      working: [
        {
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
        },
      ],
    }
    const projects = service(board)

    await projects.refresh()
    const view = projects.view()

    expect(view.sources.slice(0, 2)).toEqual([
      { source: 'tasks', state: 'ok', checkedAt: Date.parse('2026-12-22T00:00:00Z') },
      { source: 'waiting', state: 'ok', checkedAt: Date.parse('2026-12-22T00:00:00Z') },
    ])
    expect(view.waiting.map((item) => item.n)).toEqual([3])
    expect(view.lanes[0]?.cards[0]).toMatchObject({
      title: 'Add search',
      waiting: [3],
      worker: { address: 't9', status: 'working' },
    })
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
    const projects = service()
    await projects.refresh()

    await writeFile(path, '# Tasks\n\nmid-edit\n')
    await projects.refresh()
    const view = projects.view()

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['lynx'])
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
    const worker: Card = {
      address: 't5',
      where: null,
      name: 'feature-x',
      repo: 'lynx-feature-x',
      title: null,
      status: 'working',
      since: 0,
      sinceIsLowerBound: false,
      progress: null,
      agent: 'claude-code',
      statusEpoch: 0,
      lastReply: null,
      question: null,
    }
    const projects = service({ ...emptyBoard, working: [worker] })

    await projects.refresh()

    expect(projects.view().lanes.map((lane) => lane.repo)).toEqual(['lynx'])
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

    expect(view.quiet).toEqual(['heron'])
    expect(view.sources[2]).toEqual({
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

    expect(projects.view().sources[2]).toEqual({ source: 'github', state: 'ok', checkedAt: 88 })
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
        ['heron', { landings: [], deploys: [deploy], commits: [], pending: false }],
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
        ['heron', { landings: [], deploys: [deploy], commits: [], pending: false }],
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
        ['heron', { landings: [], deploys: [deploy], commits: [commit], pending: false }],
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
