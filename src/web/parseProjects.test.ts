import { describe, expect, it } from 'vitest'
import type { ProjectsView } from '../shared/projects'
import { parseProjects } from './parseProjects'

const view: ProjectsView = {
  waiting: [
    {
      n: 3,
      text: 'Pick one',
      repo: 'lynx',
      task: null,
      pr: null,
      plan: 'https://claude.ai/artifact/P',
      since: '2026-12-20',
    },
  ],
  lanes: [
    {
      repo: 'lynx',
      cards: [
        {
          id: 'task:0:lynx',
          title: 'Add search',
          status: 'in_review',
          reason: null,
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
          worker: { address: 't4', name: 'lynx-search', status: 'working' },
          date: '2026-12-20',
        },
      ],
    },
    { repo: null, cards: [] },
  ],
  quiet: ['heron'],
  herdr: 'connected',
  sources: [
    { source: 'tasks', state: 'ok', checkedAt: 5 },
    { source: 'waiting', state: 'missing', path: '/o/WAITING.json' },
    { source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: null },
  ],
}

describe('parseProjects', () => {
  it('accepts a well-formed view', () => {
    expect(parseProjects(structuredClone(view))).toEqual(view)
  })

  it.each([
    ['a missing list', { ...view, quiet: undefined }],
    ['an unknown Herdr state', { ...view, herdr: 'maybe' }],
    [
      'an unknown card status',
      {
        ...view,
        lanes: [{ repo: 'lynx', cards: [{ ...view.lanes[0]?.cards[0], status: 'shipped' }] }],
      },
    ],
    ['a waiting item without a number', { ...view, waiting: [{ ...view.waiting[0], n: '3' }] }],
    ['an unknown source state', { ...view, sources: [{ source: 'tasks', state: 'weird' }] }],
    [
      'a pull with an unknown deploy state',
      {
        ...view,
        lanes: [
          {
            repo: 'lynx',
            cards: [
              {
                ...view.lanes[0]?.cards[0],
                pulls: [{ ...view.lanes[0]?.cards[0]?.pulls[0], deploy: 'later' }],
              },
            ],
          },
        ],
      },
    ],
  ])('refuses %s', (_name, body) => {
    expect(parseProjects(body)).toBeNull()
  })
})
