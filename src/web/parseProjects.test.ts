import { describe, expect, it } from 'vitest'
import type { ProjectCard, ProjectsView } from '../shared/projects'
import type { WaitingCard } from '../shared/waiting'
import { parseProjects } from './parseProjects'

const card: ProjectCard = {
  id: 'ticket:k1',
  title: 'Add search',
  stage: 'review',
  repo: 'lynx',
  pill: { text: 'Codex review', tone: 'plain' },
  waiting: [3],
  plans: ['https://claude.ai/artifact/P'],
  pulls: [
    {
      url: 'https://github.com/hokita/lynx/pull/7',
      number: 7,
      state: 'open',
      draft: false,
      codex: 'waiting',
      ci: 'passing',
      deploy: null,
    },
  ],
  worker: {
    address: 't4',
    name: 'lynx-search',
    status: 'working',
    since: 5,
    sinceIsLowerBound: false,
  },
  ticket: 'k1',
  link: 'https://claude.ai/artifact/L',
  date: '2026-12-20',
}

const item: WaitingCard = {
  n: 52,
  title: 'Add the SwitchBot secrets',
  project: 'gecko',
  options: ['Now', 'Later'],
  recommendation: 'Now',
  impact: 'Plug tools wait',
  detail: 'Steps',
  ticket: 'k4',
  link: 'https://claude.ai/artifact/S',
  since: '2026-12-30',
}

const view: ProjectsView = {
  waiting: [
    item,
    {
      ...item,
      n: 3,
      options: null,
      recommendation: null,
      impact: null,
      detail: null,
      ticket: null,
      link: null,
      since: null,
    },
  ],
  cards: [
    card,
    {
      ...card,
      id: 'waiting:3',
      repo: null,
      pill: null,
      worker: null,
      ticket: null,
      link: null,
      date: null,
    },
  ],
  projects: ['lynx', 'gecko'],
  hidden: [{ project: 'penguin', tickets: 2 }],
  herdr: 'connected',
  sources: [
    { source: 'tasks', state: 'ok', changedAt: 5 },
    { source: 'waitingStore', state: 'ok', changedAt: 6 },
    { source: 'tickets', state: 'invalid', error: 'not JSON' },
    { source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: null },
  ],
}

describe('parseProjects', () => {
  it('accepts a well-formed view', () => {
    expect(parseProjects(structuredClone(view))).toEqual(view)
  })

  it.each([
    ['a missing card list', { ...view, cards: undefined }],
    ['a missing project list', { ...view, projects: undefined }],
    ['a project that is not text', { ...view, projects: ['lynx', 3] }],
    [
      'a hidden count that is not a whole number',
      { ...view, hidden: [{ project: 'x', tickets: 1.5 }] },
    ],
    ['a hidden entry without a project', { ...view, hidden: [{ tickets: 1 }] }],
    ['an unknown Herdr state', { ...view, herdr: 'maybe' }],
    ['an unknown stage', { ...view, cards: [{ ...card, stage: 'shipped' }] }],
    ['an unknown pill tone', { ...view, cards: [{ ...card, pill: { text: 'x', tone: 'loud' } }] }],
    ['a ticket id that is not text', { ...view, cards: [{ ...card, ticket: 1 }] }],
    [
      'a worker without the time its status changed',
      { ...view, cards: [{ ...card, worker: { address: 't4', name: null, status: 'working' } }] },
    ],
    ['a waiting number that is not a number', { ...view, cards: [{ ...card, waiting: ['3'] }] }],
    ['a missing waiting list', { ...view, waiting: undefined }],
    ['a waiting item without a title', { ...view, waiting: [{ ...item, title: undefined }] }],
    ['options that are not text', { ...view, waiting: [{ ...item, options: [1] }] }],
    ['an unknown source state', { ...view, sources: [{ source: 'tasks', state: 'weird' }] }],
    [
      'a pull with an unknown deploy state',
      { ...view, cards: [{ ...card, pulls: [{ ...card.pulls[0], deploy: 'maybe' }] }] },
    ],
  ])('refuses %s', (_, body) => {
    expect(parseProjects(body)).toBeNull()
  })
})
