import { describe, expect, it } from 'vitest'
import type { ProjectCard, ProjectsView } from '../shared/projects'
import { parseProjects } from './parseProjects'

const card: ProjectCard = {
  id: 'ticket:k1',
  title: 'Add search',
  stage: 'review',
  repo: 'lynx',
  pill: { text: 'Codex review', tone: 'plain' },
  waiting: [{ n: 3, text: 'Pick one' }],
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

const view: ProjectsView = {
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
  herdr: 'connected',
  sources: [
    { source: 'tasks', state: 'ok', changedAt: 5 },
    { source: 'waiting', state: 'missing', path: '/o/WAITING.json' },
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
    ['an unknown Herdr state', { ...view, herdr: 'maybe' }],
    ['an unknown stage', { ...view, cards: [{ ...card, stage: 'shipped' }] }],
    ['an unknown pill tone', { ...view, cards: [{ ...card, pill: { text: 'x', tone: 'loud' } }] }],
    ['a ticket id that is not text', { ...view, cards: [{ ...card, ticket: 1 }] }],
    [
      'a worker without the time its status changed',
      { ...view, cards: [{ ...card, worker: { address: 't4', name: null, status: 'working' } }] },
    ],
    ['a waiting item without its text', { ...view, cards: [{ ...card, waiting: [{ n: 3 }] }] }],
    ['an unknown source state', { ...view, sources: [{ source: 'tasks', state: 'weird' }] }],
    [
      'a pull with an unknown deploy state',
      { ...view, cards: [{ ...card, pulls: [{ ...card.pulls[0], deploy: 'maybe' }] }] },
    ],
  ])('refuses %s', (_, body) => {
    expect(parseProjects(body)).toBeNull()
  })
})
