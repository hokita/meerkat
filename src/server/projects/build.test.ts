import { describe, expect, it } from 'vitest'
import type { WaitingItem } from '../../shared/projects.js'
import type { AgentStatus, Card } from '../../shared/types.js'
import { buildProjects } from './build.js'
import type { GithubPull, GithubSnapshot } from './github-parse.js'
import type { TaskRow } from './tasks.js'

const NOW = Date.parse('2026-12-22T00:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

function task(overrides: Partial<TaskRow> = {}): TaskRow {
  return {
    date: '2026-12-10',
    workers: ['t9', 'lynx-search'],
    repos: ['lynx'],
    task: 'Add search',
    status: 'running',
    pulls: [],
    plans: [],
    ...overrides,
  }
}

function session(address: string, status: AgentStatus, overrides: Partial<Card> = {}): Card {
  return {
    address,
    where: null,
    name: null,
    repo: 'lynx',
    title: null,
    status,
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

function waiting(n: number, overrides: Partial<WaitingItem> = {}): WaitingItem {
  return {
    n,
    text: `item ${n}`,
    repo: null,
    task: null,
    pr: null,
    plan: null,
    since: null,
    ...overrides,
  }
}

function onlyCard(view: ReturnType<typeof buildProjects>) {
  expect(view.lanes).toHaveLength(1)
  expect(view.lanes[0]?.cards).toHaveLength(1)
  return view.lanes[0]?.cards[0]
}

describe('buildProjects', () => {
  it('puts an active task in its repo lane with its links', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [
        task({
          pulls: ['https://github.com/hokita/lynx/pull/4'],
          plans: ['https://claude.ai/artifact/P1'],
        }),
      ],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes[0]?.repo).toBe('lynx')
    expect(onlyCard(view)).toEqual({
      id: 'task:0:lynx',
      title: 'Add search',
      status: 'in_progress',
      reason: null,
      waiting: [],
      plans: ['https://claude.ai/artifact/P1'],
      pulls: [
        {
          url: 'https://github.com/hokita/lynx/pull/4',
          number: 4,
          state: null,
          draft: false,
          codex: null,
          ci: null,
          deploy: null,
        },
      ],
      worker: null,
      date: '2026-12-10',
    })
  })

  it.each([['done'], ['cancelled'], ['stopped'], ['failed']])('leaves out a %s task', (status) => {
    expect(
      buildProjects({
        github: null,
        now: NOW,
        tasks: [task({ status })],
        waiting: [],
        sessions: [],
      }).lanes
    ).toEqual([])
  })

  it.each<[string, Partial<TaskRow>, AgentStatus | null, string, string | null]>([
    ['a running task', {}, null, 'in_progress', null],
    ['a planned task', { status: 'planned' }, null, 'planned', null],
    [
      'a task waiting for the user with a plan',
      { status: 'waiting for user', plans: ['https://claude.ai/artifact/P'] },
      null,
      'planned',
      null,
    ],
    [
      'a task waiting for the user without a plan',
      { status: 'waiting for user' },
      null,
      'blocked',
      'waiting for you',
    ],
    ['a blocked task', { status: 'blocked' }, null, 'blocked', 'blocked'],
    ['a running task whose worker is blocked', {}, 'blocked', 'blocked', null],
    ['a running task whose worker failed', {}, 'error', 'blocked', null],
    ['a planned task whose worker is working', { status: 'planned' }, 'working', 'planned', null],
  ])('derives the status of %s', (_name, row, workerStatus, status, reason) => {
    const sessions = workerStatus === null ? [] : [session('t9', workerStatus)]
    const card = onlyCard(
      buildProjects({ github: null, now: NOW, tasks: [task(row)], waiting: [], sessions })
    )

    expect(card).toMatchObject({ status, reason })
  })

  it('links a worker by address or by name', () => {
    const byName = session('t20', 'working', { name: 'lynx-search' })
    const card = onlyCard(
      buildProjects({
        github: null,
        now: NOW,
        tasks: [task({ workers: ['t1', 'lynx-search'] })],
        waiting: [],
        sessions: [byName],
      })
    )

    expect(card?.worker).toEqual({ address: 't20', name: 'lynx-search', status: 'working' })
  })

  it('puts a task that names several repos in each lane and one that names none in the general lane', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [
        task({ repos: ['lynx', 'heron'] }),
        task({ repos: [], task: 'Audit all', date: '2026-12-01' }),
      ],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes.map((lane) => [lane.repo, lane.cards.map((card) => card.id)])).toEqual([
      ['heron', ['task:0:heron']],
      ['lynx', ['task:0:lynx']],
      [null, ['task:1:']],
    ])
  })

  it('badges a card with the waiting items that name its worker, pull or plan, and adds their plans', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [task({ pulls: ['https://github.com/hokita/lynx/pull/4'] })],
      waiting: [
        waiting(3, { task: 'lynx-search', plan: 'https://claude.ai/artifact/W3' }),
        waiting(30, { pr: 'https://github.com/hokita/lynx/pull/4' }),
        waiting(31, { task: 'someone-else' }),
      ],
      sessions: [],
    })

    expect(onlyCard(view)).toMatchObject({
      waiting: [3, 30],
      plans: ['https://claude.ai/artifact/W3'],
    })
    expect(view.waiting.map((item) => item.n)).toEqual([3, 30, 31])
  })

  it('files a task that names no repo under the repo of its waiting item', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [task({ repos: [] })],
      waiting: [waiting(30, { task: 't9', repo: 'heron' })],
      sessions: [],
    })

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['heron'])
  })

  it('gives a named worker that no task mentions its own card while it works or is stuck', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [],
      waiting: [],
      sessions: [
        session('t5', 'working', { name: 'heron-fix', repo: 'heron', title: 'Fix the login' }),
        session('t6', 'blocked', { name: 'heron-ask', repo: 'heron' }),
        session('t7', 'idle', { name: 'heron-idle', repo: 'heron' }),
        session('t8', 'working', { name: null, repo: 'heron' }),
      ],
    })

    expect(view.lanes[0]?.cards.map((card) => [card.id, card.title, card.status])).toEqual([
      ['session:t5', 'Fix the login', 'in_progress'],
      ['session:t6', 'heron-ask', 'blocked'],
    ])
  })

  it('badges a standalone worker card with waiting items that name it and ranks its lane first', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [task({ repos: ['lynx'], date: '2026-12-20' })],
      waiting: [
        waiting(5, { task: 'heron-ask', plan: 'https://claude.ai/artifact/W5' }),
        waiting(6, { task: 't6' }),
      ],
      sessions: [session('t6', 'working', { name: 'heron-ask', repo: 'heron' })],
    })

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['heron', 'lynx'])
    expect(view.lanes[0]?.cards[0]).toMatchObject({
      id: 'session:t6',
      waiting: [5, 6],
      plans: ['https://claude.ai/artifact/W5'],
    })
  })

  it('keeps a repo whose name starts with another lane name in its own lane', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [task({ workers: ['t1'] })],
      waiting: [],
      sessions: [session('t5', 'working', { name: 'tools-fix', repo: 'lynx-tools' })],
    })

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['lynx', 'lynx-tools'])
  })

  it('orders lanes by waiting items, then blocked cards, then the latest task date', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [
        task({ repos: ['old'], date: '2026-12-01', workers: ['a'] }),
        task({ repos: ['new'], date: '2026-12-20', workers: ['b'] }),
        task({ repos: ['stuck'], date: '2026-11-01', workers: ['c'], status: 'blocked' }),
        task({ repos: ['asks'], date: '2026-10-01', workers: ['d'] }),
      ],
      waiting: [waiting(1, { task: 'd' })],
      sessions: [],
    })

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['asks', 'stuck', 'new', 'old'])
  })

  it('orders cards in a lane by status, then newest first', () => {
    const view = buildProjects({
      github: null,
      now: NOW,
      tasks: [
        task({ task: 'older running', date: '2026-12-01', workers: ['a'] }),
        task({ task: 'blocked', status: 'blocked', workers: ['b'] }),
        task({ task: 'newer running', date: '2026-12-09', workers: ['c'] }),
        task({ task: 'planned', status: 'planned', workers: ['d'] }),
      ],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes[0]?.cards.map((card) => card.title)).toEqual([
      'planned',
      'newer running',
      'older running',
      'blocked',
    ])
  })
})

function gh(overrides: Partial<GithubPull> = {}): GithubPull {
  const number = overrides.number ?? 4
  return {
    repo: 'lynx',
    url: `https://github.com/hokita/lynx/pull/${number}`,
    number,
    title: `Pull ${number}`,
    state: 'open',
    draft: false,
    mergedAt: null,
    codex: 'waiting',
    ci: 'passing',
    deploy: null,
    ...overrides,
  }
}

function merged(number: number, deploy: GithubPull['deploy'], daysAgo = 1): GithubPull {
  const mergedAt = new Date(NOW - daysAgo * DAY_MS).toISOString()
  return gh({ number, state: 'merged', mergedAt, codex: null, deploy })
}

function snapshot(pulls: GithubPull[], repos: GithubSnapshot['repos'] = []): GithubSnapshot {
  return { repos, pulls }
}

const url = (n: number) => `https://github.com/hokita/lynx/pull/${n}`

describe('buildProjects with GitHub', () => {
  it('fills a task card pull chip from GitHub', () => {
    const view = buildProjects({
      github: snapshot([gh({ codex: 'approved', ci: 'failing', draft: true })]),
      now: NOW,
      tasks: [task({ pulls: [url(4)] })],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes[0]?.cards[0]?.pulls).toEqual([
      {
        url: url(4),
        number: 4,
        state: 'open',
        draft: true,
        codex: 'approved',
        ci: 'failing',
        deploy: null,
      },
    ])
  })

  it.each<[string, Partial<TaskRow>, GithubPull[], string, string | null]>([
    ['a running task with an open pull', {}, [gh()], 'in_review', null],
    ['a running task whose pulls are all merged', {}, [merged(4, 'success')], 'in_progress', null],
    [
      'a done task whose deploys all succeeded',
      { status: 'done' },
      [merged(4, 'success'), merged(5, 'none')],
      'deployed',
      null,
    ],
    [
      'a done task with a deploy still running',
      { status: 'done' },
      [merged(4, 'running')],
      'merged',
      'deploying',
    ],
    [
      'a done task in a repo without deploys',
      { status: 'done' },
      [merged(4, 'none')],
      'merged',
      'no deploy',
    ],
    [
      'a done task with one pull still open',
      { status: 'done' },
      [merged(4, 'success'), gh({ number: 5 })],
      'in_review',
      null,
    ],
    [
      'a task whose deploy failed',
      { status: 'done' },
      [merged(4, 'failed')],
      'blocked',
      'deploy failed',
    ],
    [
      'a task waiting for the user after its deploy',
      { status: 'waiting for user', plans: ['https://claude.ai/artifact/P'] },
      [merged(4, 'success')],
      'deployed',
      null,
    ],
  ])('derives the status of %s', (_name, row, pulls, status, reason) => {
    const view = buildProjects({
      github: snapshot(pulls),
      now: NOW,
      tasks: [task({ ...row, pulls: pulls.map((pull) => pull.url) })],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes[0]?.cards[0]).toMatchObject({ status, reason })
  })

  it('does not call a done task merged or deployed while GitHub has not returned all its pulls', () => {
    const view = buildProjects({
      github: snapshot([merged(4, 'success')]),
      now: NOW,
      tasks: [task({ status: 'done', pulls: [url(4), url(5)] })],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes[0]?.cards[0]).toMatchObject({
      status: 'in_review',
      reason: 'not every pull checked',
    })
  })

  it('drops a done task once its last pull merged more than seven days ago', () => {
    const view = buildProjects({
      github: snapshot([merged(4, 'success', 8)]),
      now: NOW,
      tasks: [task({ status: 'done', pulls: [url(4)] })],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes).toEqual([])
  })

  it('leaves out a done task whose pulls GitHub did not return', () => {
    const view = buildProjects({
      github: snapshot([]),
      now: NOW,
      tasks: [task({ status: 'done', pulls: [url(4)] })],
      waiting: [],
      sessions: [],
    })

    expect(view.lanes).toEqual([])
  })

  it('gives a pull no task mentions its own card, with waiting items that name it', () => {
    const view = buildProjects({
      github: snapshot([
        gh({
          number: 9,
          title: 'Bump lodash',
          repo: 'heron',
          url: 'https://github.com/hokita/heron/pull/9',
        }),
        merged(10, 'success', 9),
      ]),
      now: NOW,
      tasks: [],
      waiting: [waiting(2, { pr: 'https://github.com/hokita/heron/pull/9' })],
      sessions: [],
    })

    expect(view.lanes.map((lane) => lane.repo)).toEqual(['heron'])
    expect(view.lanes[0]?.cards[0]).toMatchObject({
      id: 'pull:https://github.com/hokita/heron/pull/9',
      title: 'Bump lodash',
      status: 'in_review',
      waiting: [2],
    })
  })

  it('lists repos pushed in the last 90 days that have no cards as quiet, newest first', () => {
    const view = buildProjects({
      github: snapshot(
        [],
        [
          { name: 'lynx', fullName: 'hokita/lynx', pushedAt: '2026-12-20T00:00:00Z' },
          { name: 'heron', fullName: 'hokita/heron', pushedAt: '2026-12-21T00:00:00Z' },
          { name: 'otter', fullName: 'hokita/otter', pushedAt: '2026-12-01T00:00:00Z' },
          { name: 'fossil', fullName: 'hokita/fossil', pushedAt: '2026-01-01T00:00:00Z' },
          { name: 'empty', fullName: 'hokita/empty', pushedAt: null },
        ]
      ),
      now: NOW,
      tasks: [task()],
      waiting: [],
      sessions: [],
    })

    expect(view.quiet).toEqual(['heron', 'otter'])
  })
})
