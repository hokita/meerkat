import { describe, expect, it } from 'vitest'
import type { ProjectCard } from '../../shared/projects.js'
import type { WaitingItem } from '../../shared/waiting.js'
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

function item(n: number, overrides: Partial<WaitingItem> = {}): WaitingItem {
  return {
    n,
    title: `ask ${n}`,
    project: null,
    options: null,
    recommendation: null,
    impact: null,
    detail: null,
    ticket: null,
    link: null,
    since: '2026-12-21',
    status: 'open',
    closedAt: null,
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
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
    projects: ['meerkat', 'lynx', 'heron'],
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

const PUSHED: LocalFacts = { ...CLEAN, git: { head: 's1', clean: true, pushed: 's1' } }

describe('buildProjects', () => {
  it('shows only tickets of the projects in scope, taking the worker repo when a ticket names none', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', project: 'meerkat' }),
        ticket({ id: 'k2', project: 'corgi' }),
        ticket({ id: 'k3', project: null, session: 't3' }),
        ticket({ id: 'k4', project: null, session: 't4' }),
        ticket({ id: 'k5', project: null }),
      ],
      sessions: [session('t3', 'working'), session('t4', 'working', { repo: 'gecko' })],
    })
    expect(cards.map((each) => [each.id, each.repo])).toEqual([
      ['ticket:k1', 'meerkat'],
      ['ticket:k3', 'lynx'],
    ])
  })

  it('names the projects in scope in order, and counts the tickets of each project left out', () => {
    const built = build({
      tickets: [
        ticket({ id: 'k1', project: 'meerkat' }),
        ticket({ id: 'k2', project: 'corgi' }),
        ticket({ id: 'k3', project: 'penguin' }),
        ticket({ id: 'k4', project: 'corgi' }),
        ticket({ id: 'k5', project: null }),
      ],
    })
    expect(built.projects).toEqual(['meerkat', 'lynx', 'heron'])
    expect(built.hidden).toEqual([
      { project: 'corgi', tickets: 2 },
      { project: 'penguin', tickets: 1 },
    ])
  })

  it('never turns TASKS.md rows or pull requests into cards', () => {
    const { cards } = build({
      tasks: [task({ status: 'running' }), task({ status: 'planned', workers: [] })],
      github: { repos: [], pulls: [pull(), pull({ url: `${PULL}5`, state: 'merged' })] },
    })
    expect(cards).toEqual([])
  })

  it('shows a live worker of a project in scope that has no ticket, marked so', () => {
    const { cards } = build({
      sessions: [
        session('t3', 'idle', { name: 'lynx-fix', title: 'Fix the map' }),
        session('t4', 'working'),
        session('t5', 'working', { name: 'corgi-plan', repo: 'corgi' }),
      ],
    })
    expect(only(cards)).toMatchObject({
      id: 'session:t3',
      title: 'Fix the map',
      stage: 'dev',
      repo: 'lynx',
      pill: { text: 'no ticket', tone: 'plain' },
      worker: { address: 't3', name: 'lynx-fix', status: 'idle' },
    })
  })

  it('places a worker without a ticket by what it does', () => {
    const workers = new Map<string, WorkerFacts>([
      ['t3', { address: 't3', cwd: '/w', pid: 1, stage: 'review' }],
    ])
    const labelled = build({ sessions: [session('t3', 'working', { name: 'fix' })], workers })
    const asking = build({ sessions: [session('t3', 'blocked', { name: 'fix' })] })
    expect(only(labelled.cards).stage).toBe('review')
    expect(only(asking.cards).stage).toBe('dev')
  })

  it('gives a worker without a ticket the plans of its task, through its aliases too', () => {
    const { cards } = build({
      sessions: [session('t9', 'done', { name: 'lynx-search' })],
      tasks: [
        task({ workers: ['lynx-ws', 'lynx-search'], plans: ['https://claude.ai/artifact/P'] }),
      ],
    })
    expect(only(cards)).toMatchObject({
      stage: 'dev',
      waiting: [],
      plans: ['https://claude.ai/artifact/P'],
    })
  })

  it('lists open waiting items by number, with the project of their ticket', () => {
    const view = build({
      tickets: [ticket({ id: 'k4', project: 'lynx', status: 'dev' })],
      waiting: [
        item(52, { ticket: 'k4', options: [] }),
        item(3, { project: 'sango' }),
        item(9, { status: 'closed', closedAt: '2026-12-21T01:00:00Z' }),
      ],
    })
    expect(view.waiting).toEqual([
      {
        n: 3,
        title: 'ask 3',
        project: 'sango',
        options: null,
        recommendation: null,
        impact: null,
        detail: null,
        ticket: null,
        link: null,
        since: '2026-12-21',
      },
      expect.objectContaining({ n: 52, project: 'lynx', ticket: 'k4', options: [] }),
    ])
    expect(only(view.cards)).toMatchObject({ id: 'ticket:k4', waiting: [52] })
  })

  it('places a ticket by its status and lets it absorb the worker and task it names', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'lynx-search', link: 'https://claude.ai/artifact/X' })],
      tasks: [task()],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      local: () => ({ ...CLEAN, activity: 'checks' }),
      waiting: [item(5, { ticket: 'k1' })],
    })
    expect(only(cards)).toEqual({
      id: 'ticket:k1',
      title: 'Stage lanes',
      stage: 'test',
      repo: 'meerkat',
      pill: { text: 'checks running', tone: 'plain' },
      waiting: [5],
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

  it('keeps the task links on the ticket the worker is on, else on its newest done ticket, never on todo', () => {
    const links = (status: 'dev' | 'done') =>
      build({
        tickets: [
          ticket({ id: 'k1', status, session: 'lynx-search' }),
          ticket({
            id: 'k2',
            status: 'todo',
            session: 'lynx-search',
            updatedAt: '2026-12-22T00:00:00Z',
          }),
        ],
        tasks: [task({ pulls: [PULL], plans: ['https://claude.ai/artifact/P'] })],
        sessions: [session('t9', 'done', { name: 'lynx-search' })],
      }).cards.map((each) => [each.id, each.plans, each.pulls.length, each.worker?.address ?? null])
    expect(links('dev')).toEqual([
      ['ticket:k2', [], 0, null],
      ['ticket:k1', ['https://claude.ai/artifact/P'], 1, 't9'],
    ])
    expect(links('done')).toEqual([
      ['ticket:k2', [], 0, null],
      ['ticket:k1', ['https://claude.ai/artifact/P'], 1, null],
    ])
  })

  it('shows CI on the ticket of a pushed worker and watches its repo until it is deployed', () => {
    const input = {
      tickets: [ticket({ session: 't3' })],
      sessions: [session('t3', 'done', { name: 'lynx-fix' })],
      local: () => PUSHED,
    }
    const running = build({ ...input, events: new Map([['lynx', events({ pending: ['s1'] })]]) })
    const failed = build({ ...input, events: new Map([['lynx', events({ failed: ['s1'] })]]) })
    const shipped = build({
      ...input,
      events: new Map([['lynx', events({ passed: ['s1'], deploys: [deploy('s1')] })]]),
    })

    expect(only(running.cards).pill).toEqual({ text: 'CI running', tone: 'plain' })
    expect(running.watched).toEqual(['lynx'])
    expect(only(failed.cards).pill).toEqual({ text: 'CI failed', tone: 'bad' })
    expect(failed.watched).toEqual(['lynx'])
    expect(only(shipped.cards).pill).toEqual({ text: 'deployed', tone: 'plain' })
    expect(shipped.watched).toEqual([])
  })

  it.each([
    ['done', 'worker done', 'plain'],
    ['blocked', 'waiting for you', 'attention'],
  ] as const)('says on its ticket that a worker is %s', (status, text, tone) => {
    const { cards } = build({
      tickets: [ticket({ session: 't3' })],
      sessions: [session('t3', status, { name: 'lynx-plan' })],
    })
    expect(only(cards).pill).toEqual({ text, tone })
  })

  it('keeps a ticket for a session that is gone, and takes the repo of its worker when it names none', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'gone' }), ticket({ id: 'k2', project: null, session: 't3' })],
      sessions: [session('t3', 'working', { repo: 'heron' })],
    })
    expect(cards.map((each) => [each.id, each.repo, each.worker?.address ?? null])).toEqual([
      ['ticket:k1', 'meerkat', null],
      ['ticket:k2', 'heron', 't3'],
    ])
  })

  it('gives a worker, its activity pill and chip only to the ticket it is on, never to todo or done', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', status: 'done', session: 't9' }),
        ticket({ id: 'k2', status: 'dev', session: 't9' }),
        ticket({ id: 'k3', status: 'todo', session: 't9', updatedAt: '2026-12-22T09:00:00Z' }),
      ],
      sessions: [session('t9', 'working', { name: 'lynx-search' })],
      local: () => ({ ...CLEAN, activity: 'checks' }),
    })
    expect(cards.map((each) => [each.id, each.worker?.address ?? null, each.pill])).toEqual([
      ['ticket:k3', null, null],
      ['ticket:k2', 't9', { text: 'checks running', tone: 'plain' }],
      ['ticket:k1', null, null],
    ])
  })

  it('gives a worker on several active tickets to the one moved last', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k40', status: 'test', session: 't7k', updatedAt: '2026-12-31T08:00:00Z' }),
        ticket({ id: 'k41', status: 'review', session: 't7k', updatedAt: '2026-12-31T09:00:00Z' }),
      ],
      sessions: [session('t7k', 'working', { name: 'aoharu-trick-plan' })],
    })
    expect(cards.map((each) => [each.id, each.worker?.address ?? null])).toEqual([
      ['ticket:k40', null],
      ['ticket:k41', 't7k'],
    ])
  })

  it('counts Deploying as active and gives Pre-deploy the worker only when nothing is active', () => {
    const sessions = [session('t7k', 'idle', { name: 'aoharu-trick-plan' })]
    const holder = (tickets: Ticket[]) =>
      build({ tickets, sessions }).cards.flatMap((each) => (each.worker === null ? [] : [each.id]))
    const queued = ticket({
      id: 'k45',
      status: 'pre-deploy',
      session: 't7k',
      updatedAt: '2026-12-31T10:00:00Z',
    })
    const landing = ticket({ id: 'k54', status: 'deploying', session: 't7k' })
    const building = ticket({ id: 'k55', status: 'dev', session: 't7k' })
    const shipped = ticket({ id: 'k44', status: 'done', session: 't7k' })
    expect(holder([queued, landing])).toEqual(['ticket:k54'])
    expect(holder([queued, building])).toEqual(['ticket:k55'])
    expect(holder([queued, shipped])).toEqual(['ticket:k45'])
  })

  it('shows a worker whose tickets are all todo or done on none of them', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', status: 'done', session: 't9' }),
        ticket({ id: 'k2', status: 'todo', session: 't9' }),
      ],
      sessions: [session('t9', 'blocked', { name: 'lynx-search' })],
    })
    expect(cards.map((each) => [each.id, each.worker, each.pill])).toEqual([
      ['ticket:k2', null, null],
      ['ticket:k1', null, null],
    ])
  })

  it('puts a waiting item only on the ticket it names', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k40', status: 'test', session: 't7k' }),
        ticket({ id: 'k42', status: 'todo', session: 't7k' }),
      ],
      sessions: [session('t7k', 'working', { name: 'aoharu-trick-plan' })],
      waiting: [item(82, { ticket: 'k40' })],
    })
    expect(cards.map((each) => [each.id, each.waiting])).toEqual([
      ['ticket:k42', []],
      ['ticket:k40', [82]],
    ])
  })

  it('keeps a waiting item on the open ticket of a session that has closed', () => {
    const { cards } = build({
      tickets: [ticket({ session: 'gone', status: 'review' })],
      waiting: [item(5, { ticket: 'k1' })],
    })
    expect(only(cards)).toMatchObject({ id: 'ticket:k1', waiting: [5], worker: null })
  })

  it('drops the worker pill of a ticket while an open item waits on it', () => {
    const { cards } = build({
      tickets: [ticket({ session: 't9', status: 'review' })],
      sessions: [session('t9', 'blocked', { name: 'lynx-search' })],
      waiting: [item(5, { ticket: 'k1' }), item(6, { ticket: 'k1', status: 'closed' })],
    })
    expect(only(cards)).toMatchObject({ pill: null, waiting: [5] })
  })

  it('orders cards by lane, then those that need you, then the newest', () => {
    const { cards } = build({
      tickets: [
        ticket({ id: 'k1', title: 'old', status: 'todo', updatedAt: '2026-12-18T00:00:00Z' }),
        ticket({ id: 'k2', title: 'new', status: 'todo', updatedAt: '2026-12-21T00:00:00Z' }),
        ticket({ id: 'k3', title: 'asks', status: 'dev', session: 'gone' }),
        ticket({ id: 'k4', title: 'busy', status: 'dev', updatedAt: '2026-12-22T00:00:00Z' }),
        ticket({ id: 'k5', title: 'shipped', status: 'done' }),
        ticket({ id: 'k6', title: 'landing', status: 'deploying' }),
        ticket({ id: 'k7', title: 'queued', status: 'pre-deploy' }),
        ticket({ id: 'k8', title: 'reviewing', status: 'review' }),
      ],
      waiting: [item(1, { ticket: 'k3' })],
    })
    expect(cards.map((each) => each.title)).toEqual([
      'new',
      'old',
      'asks',
      'busy',
      'reviewing',
      'queued',
      'landing',
      'shipped',
    ])
  })

  it('shows no card for a worker in scope whose ticket belongs to another project', () => {
    const { cards } = build({
      tickets: [ticket({ project: 'corgi', session: 't3' })],
      sessions: [session('t3', 'working', { name: 'lynx-fix' })],
    })
    expect(cards).toEqual([])
  })
})
