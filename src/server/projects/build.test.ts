import { describe, expect, it } from 'vitest'
import type { ProjectCard, WaitingItem } from '../../shared/projects.js'
import type { Deploy } from '../../shared/timeline.js'
import type { Ticket } from '../../shared/tickets.js'
import type { AgentStatus, Card } from '../../shared/types.js'
import type { WorkerFacts } from '../supervisor.js'
import type { RepoEvents } from '../timeline/github-events.js'
import { buildProjects, type ProjectsInput } from './build.js'
import type { GithubPull } from './github-parse.js'
import type { LocalFacts } from './local-work.js'
import type { TaskRow } from './tasks.js'

const NOW = Date.parse('2026-12-22T00:00:00Z')
const PULL = 'https://github.com/hokita/lynx/pull/4'

function task(overrides: Partial<TaskRow> = {}): TaskRow {
  return {
    date: '2026-12-20',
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

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 'k1',
    title: 'Stage lanes',
    project: 'meerkat',
    status: 'test',
    session: null,
    link: null,
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T09:00:00Z',
    ...overrides,
  }
}

function pull(overrides: Partial<GithubPull> = {}): GithubPull {
  return {
    repo: 'lynx',
    url: PULL,
    number: 4,
    title: 'Bump vite',
    state: 'open',
    draft: false,
    mergedAt: null,
    codex: null,
    ci: null,
    deploy: null,
    ...overrides,
  }
}

function deploy(sha: string): Deploy {
  return { id: 'd', at: '', workflow: 'Deploy', result: 'success', url: '', sha }
}

const CLEAN: LocalFacts = {
  git: { head: 'h', clean: true, pushed: null },
  activity: null,
  kept: false,
}

function build(input: Partial<ProjectsInput>) {
  return buildProjects({
    tasks: [],
    waiting: [],
    sessions: [],
    workers: new Map(),
    local: () => null,
    events: new Map(),
    github: null,
    tickets: [],
    herdrConnected: true,
    now: NOW,
    ...input,
  })
}

function only(cards: ProjectCard[]): ProjectCard {
  expect(cards).toHaveLength(1)
  const [card] = cards
  if (card === undefined) throw new Error('no card')
  return card
}

function events(partial: Partial<RepoEvents>): RepoEvents {
  return {
    landings: [],
    deploys: [],
    commits: [],
    pending: [],
    passed: [],
    failed: [],
    ...partial,
  }
}

describe('buildProjects', () => {
  it('places a task without a worker by its status, with its links', () => {
    const card = only(
      build({
        tasks: [task({ status: 'planned', plans: ['https://claude.ai/artifact/P1'] })],
      }).cards
    )
    expect(card).toEqual({
      id: 'task:0:lynx',
      title: 'Add search',
      stage: 'todo',
      repo: 'lynx',
      pill: null,
      waiting: [],
      plans: ['https://claude.ai/artifact/P1'],
      pulls: [],
      worker: null,
      ticket: null,
      link: null,
      date: '2026-12-20',
    })
  })

  it('shows finished tasks for 7 days', () => {
    const { cards } = build({
      tasks: [
        task({ status: 'done', date: '2026-12-16' }),
        task({ status: 'done', date: '2026-12-14' }),
      ],
    })
    expect(cards.map((card) => card.stage)).toEqual(['done'])
  })

  it('moves a task with a live worker by what the worker does', () => {
    const { cards } = build({
      tasks: [task()],
      sessions: [session('t9', 'working')],
      local: () => ({ ...CLEAN, activity: 'codex' }),
    })
    expect(only(cards)).toMatchObject({
      stage: 'review',
      pill: { text: 'Codex review', tone: 'plain' },
      worker: { address: 't9', name: null, status: 'working' },
    })
  })

  it('puts a pushed worker in Test until its deploy succeeds, and watches its repo', () => {
    const pushed = { ...CLEAN, git: { head: 's1', clean: true, pushed: 's1' } }
    const input = {
      sessions: [session('t3', 'done', { name: 'lynx-fix' })],
      local: () => pushed,
    }
    const running = build({ ...input, events: new Map([['lynx', events({ pending: ['s1'] })]]) })
    const shipped = build({
      ...input,
      events: new Map([['lynx', events({ passed: ['s1'], deploys: [deploy('s1')] })]]),
    })

    expect(only(running.cards)).toMatchObject({ stage: 'test', pill: { text: 'CI running' } })
    expect(running.watched).toEqual(['lynx'])
    expect(only(shipped.cards)).toMatchObject({ stage: 'done', pill: { text: 'deployed' } })
    expect(shipped.watched).toEqual([])
  })

  it('keeps watching the repo of a pushed worker whose CI failed, so a retry is seen', () => {
    const pushed = { ...CLEAN, git: { head: 's1', clean: true, pushed: 's1' } }
    const failed = build({
      sessions: [session('t3', 'done', { name: 'lynx-fix' })],
      local: () => pushed,
      events: new Map([['lynx', events({ failed: ['s1'] })]]),
    })

    expect(only(failed.cards)).toMatchObject({ stage: 'test', pill: { text: 'CI failed' } })
    expect(failed.watched).toEqual(['lynx'])
  })

  it('takes the stage label of a worker', () => {
    const workers = new Map<string, WorkerFacts>([
      ['t3', { address: 't3', cwd: '/w', pid: 1, stage: 'review' }],
    ])
    const { cards } = build({ sessions: [session('t3', 'working', { name: 'fix' })], workers })
    expect(only(cards)).toMatchObject({ stage: 'review', pill: { text: 'set by label' } })
  })

  it('shows a named worker without a task in development, titled by its session title', () => {
    const { cards } = build({
      sessions: [
        session('t3', 'idle', { name: 'lynx-fix', title: 'Fix the map' }),
        session('t4', 'working'),
      ],
    })
    expect(only(cards)).toMatchObject({
      id: 'session:t3',
      title: 'Fix the map',
      stage: 'dev',
      repo: 'lynx',
      worker: { address: 't3', name: 'lynx-fix' },
    })
  })

  it('links a waiting item to its worker and puts the card in Review', () => {
    const { cards } = build({
      sessions: [session('t3', 'done', { name: 'heron-plan' })],
      waiting: [waiting(12, { task: 'heron-plan', plan: 'https://claude.ai/artifact/H' })],
    })
    expect(only(cards)).toMatchObject({
      stage: 'review',
      pill: null,
      waiting: [{ n: 12, text: 'item 12' }],
      plans: ['https://claude.ai/artifact/H'],
    })
  })

  it('turns a waiting item nobody works on into a To do card', () => {
    const { cards } = build({ waiting: [waiting(3, { text: 'run aws login', repo: 'sango' })] })
    expect(only(cards)).toMatchObject({
      id: 'waiting:3',
      title: 'run aws login',
      stage: 'todo',
      repo: 'sango',
      waiting: [{ n: 3, text: 'run aws login' }],
    })
  })

  it('places a ticket by its status and lets it absorb the worker and task it names', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'lynx-search', link: 'https://claude.ai/artifact/X' })],
      tasks: [task()],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      local: () => ({ ...CLEAN, activity: 'checks' }),
      waiting: [waiting(5, { task: 'lynx-search' })],
    })
    expect(only(cards)).toEqual({
      id: 'ticket:k1',
      title: 'Stage lanes',
      stage: 'test',
      repo: 'meerkat',
      pill: { text: 'checks running', tone: 'plain' },
      waiting: [{ n: 5, text: 'item 5' }],
      plans: [],
      pulls: [],
      worker: {
        address: 't9',
        name: 'lynx-search',
        status: 'working',
        since: 0,
        sinceIsLowerBound: false,
      },
      ticket: 'k1',
      link: 'https://claude.ai/artifact/X',
      date: '2026-12-21',
    })
  })

  it('gives a ticket the waiting items that name its task by workspace', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'lynx-search' })],
      tasks: [task({ workers: ['lynx-ws', 'lynx-search'] })],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      waiting: [waiting(5, { task: 'lynx-ws' })],
    })
    expect(only(cards)).toMatchObject({ id: 'ticket:k1', waiting: [{ n: 5, text: 'item 5' }] })
  })

  it('gives a ticket the pull requests and plans of the task it absorbs', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'lynx-search' })],
      tasks: [task({ pulls: [PULL], plans: ['https://claude.ai/artifact/P'] })],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      github: { repos: [], pulls: [pull({ title: 'Add search' })] },
    })
    expect(only(cards)).toMatchObject({
      id: 'ticket:k1',
      plans: ['https://claude.ai/artifact/P'],
      pulls: [{ url: PULL, number: 4 }],
    })
  })

  it('keeps a ticket for a session that is gone, and takes the repo of its worker when it names none', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'gone' }), ticket({ id: 'k2', project: null, session: 't3' })],
      sessions: [session('t3', 'working', { repo: 'heron' })],
    })
    expect(cards.map((card) => [card.id, card.repo, card.worker?.address ?? null])).toEqual([
      ['ticket:k1', 'meerkat', null],
      ['ticket:k2', 'heron', 't3'],
    ])
  })

  it('shows a waiting item and its plan on the pull request card it names', () => {
    const { cards } = build({
      github: { repos: [], pulls: [pull()] },
      waiting: [waiting(7, { pr: PULL, plan: 'https://claude.ai/artifact/P' })],
    })
    expect(only(cards)).toMatchObject({
      id: `pull:${PULL}`,
      waiting: [{ n: 7, text: 'item 7' }],
      plans: ['https://claude.ai/artifact/P'],
    })
  })

  it('places pull requests no task links', () => {
    const { cards } = build({
      github: {
        repos: [],
        pulls: [
          pull(),
          pull({
            url: 'https://github.com/hokita/lynx/pull/5',
            state: 'merged',
            mergedAt: '2026-12-21T00:00:00Z',
            deploy: 'success',
          }),
          pull({
            url: 'https://github.com/hokita/lynx/pull/6',
            state: 'merged',
            mergedAt: '2026-12-01T00:00:00Z',
          }),
        ],
      },
    })
    expect(cards.map((card) => [card.id, card.stage])).toEqual([
      [`pull:${PULL}`, 'review'],
      ['pull:https://github.com/hokita/lynx/pull/5', 'done'],
    ])
  })

  it('places a task without a worker by its pull requests first', () => {
    const { cards } = build({
      tasks: [task({ status: 'done', pulls: [PULL] })],
      github: {
        repos: [],
        pulls: [pull({ state: 'merged', mergedAt: '2026-12-21T00:00:00Z', deploy: 'failed' })],
      },
    })
    expect(only(cards)).toMatchObject({
      stage: 'test',
      pill: { text: 'deploy failed', tone: 'bad' },
    })
  })

  it('orders cards by lane, then those that need you, then the newest', () => {
    const { cards } = build({
      tasks: [
        task({ task: 'old', date: '2026-12-18', status: 'planned', workers: [] }),
        task({ task: 'new', date: '2026-12-21', status: 'planned', workers: [] }),
        task({ task: 'asks', date: '2026-12-17', status: 'blocked', workers: [] }),
        task({ task: 'busy', date: '2026-12-19', status: 'running', workers: [] }),
      ],
    })
    expect(cards.map((card) => card.title)).toEqual(['new', 'old', 'asks', 'busy'])
  })

  it('adds a card for each day of commits on main and watches a repo whose run is going', () => {
    const { cards, watched } = build({
      events: new Map([
        [
          'lynx',
          events({
            commits: [
              {
                sha: 's1',
                parents: [],
                subject: 'Fix the map',
                at: '2026-12-21T12:00:00Z',
                url: 'https://github.com/hokita/lynx/commit/s1',
              },
            ],
            pending: ['s1'],
          }),
        ],
      ]),
    })
    expect(only(cards)).toMatchObject({ id: 'landing:lynx:2026-12-21', stage: 'test' })
    expect(watched).toEqual(['lynx'])
  })

  it.each(['running', 'waiting for user'])(
    'calls a %s task finished once its worker is gone and nothing waits on it',
    (status) => {
      const { cards } = build({ tasks: [task({ status })] })
      expect(only(cards)).toMatchObject({
        stage: 'done',
        pill: { text: 'worker closed', tone: 'plain' },
      })
    }
  )

  it('keeps a task without a worker where it was while Herdr is not connected', () => {
    const { cards } = build({ tasks: [task({ status: 'running' })], herdrConnected: false })
    expect(only(cards)).toMatchObject({ stage: 'dev', pill: { text: 'no worker' } })
  })

  it('keeps a task without a worker open while a waiting item names it, and a blocked one as it is', () => {
    const { cards } = build({
      tasks: [
        task({ status: 'waiting for user', task: 'asks' }),
        task({ status: 'blocked', task: 'stuck', workers: ['t8'] }),
      ],
      waiting: [waiting(4, { task: 'lynx-search' })],
    })
    expect(cards.map((card) => [card.title, card.stage, card.pill?.text ?? null])).toEqual([
      ['stuck', 'dev', 'blocked'],
      ['asks', 'review', null],
    ])
  })

  it.each([
    ['done', 'worker done', 'plain'],
    ['blocked', 'waiting for you', 'attention'],
  ] as const)('puts a worker Herdr calls %s in Review', (status, text, tone) => {
    const { cards } = build({ sessions: [session('t3', status, { name: 'lynx-plan' })] })
    expect(only(cards)).toMatchObject({ stage: 'review', pill: { text, tone } })
  })

  it('gives a worker and its waiting items only to its unfinished tickets', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', status: 'done', session: 't9' }),
        ticket({ id: 'k2', status: 'dev', session: 't9' }),
      ],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      local: () => ({ ...CLEAN, activity: 'checks' }),
      waiting: [waiting(5, { task: 't9' })],
    })
    expect(
      cards.map((card) => [card.id, card.worker?.address ?? null, card.waiting.length, card.pill])
    ).toEqual([
      ['ticket:k2', 't9', 1, { text: 'checks running', tone: 'plain' }],
      ['ticket:k1', null, 0, null],
    ])
  })

  it('gives a worker whose tickets are all done to the newest of them', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', status: 'done', session: 't9', updatedAt: '2026-12-21T09:00:00Z' }),
        ticket({ id: 'k2', status: 'done', session: 't9', updatedAt: '2026-12-21T10:00:00Z' }),
      ],
      sessions: [session('t9', 'done', { name: 'lynx-search' })],
      waiting: [waiting(5, { task: 't9' })],
    })
    expect(
      cards.map((card) => [card.id, card.worker?.address ?? null, card.waiting.length])
    ).toEqual([
      ['ticket:k2', 't9', 1],
      ['ticket:k1', null, 0],
    ])
  })

  it('keeps a waiting item on the open ticket of a session that has closed', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'gone', status: 'review' })],
      waiting: [waiting(5, { task: 'gone' })],
    })
    expect(only(cards)).toMatchObject({ id: 'ticket:k1', waiting: [{ n: 5 }], worker: null })
  })
})
