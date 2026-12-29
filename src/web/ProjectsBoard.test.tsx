import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ProjectCard, ProjectsView } from '../shared/projects'
import { ProjectsBoard } from './ProjectsBoard'
import type { ProjectsState } from './useProjects'

function card(overrides: Partial<ProjectCard> = {}): ProjectCard {
  return {
    id: 'task:0:lynx',
    title: 'Add search',
    status: 'in_review',
    reason: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: null,
    date: '2026-12-20',
    ...overrides,
  }
}

function view(overrides: Partial<ProjectsView> = {}): ProjectsView {
  return {
    waiting: [],
    lanes: [{ repo: 'lynx', cards: [card()] }],
    quiet: [],
    herdr: 'connected',
    sources: [
      { source: 'tasks', state: 'ok', checkedAt: 1 },
      { source: 'waiting', state: 'ok', checkedAt: 2 },
      { source: 'github', state: 'ok', checkedAt: 3 },
    ],
    ...overrides,
  }
}

function show(projects: ProjectsState, readOnly = false) {
  const onOpenSession = vi.fn()
  if (readOnly) {
    render(<ProjectsBoard projects={projects} clock={(ms) => `at ${ms}`} />)
    return { onOpenSession }
  }
  render(
    <ProjectsBoard projects={projects} onOpenSession={onOpenSession} clock={(ms) => `at ${ms}`} />
  )
  return { onOpenSession }
}

describe('ProjectsBoard', () => {
  it('shows one loading line before the first answer', () => {
    show({ state: 'loading' })

    expect(screen.getByRole('status')).toHaveTextContent('Loading projects')
  })

  it('lists the waiting items with their numbers, repos and plan links', () => {
    show({
      state: 'ok',
      view: view({
        waiting: [
          {
            n: 3,
            text: 'Issue the token',
            repo: 'heron',
            task: null,
            pr: null,
            plan: null,
            since: null,
          },
          {
            n: 30,
            text: 'Check the phone build',
            repo: null,
            task: null,
            pr: null,
            plan: 'https://claude.ai/artifact/P',
            since: null,
          },
        ],
      }),
    })

    const list = screen.getByRole('region', { name: '2 waiting for you' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      '3heronIssue the token',
      '30GeneralCheck the phone buildPlan',
    ])
    expect(within(items[1] as HTMLElement).getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/P'
    )
  })

  it('shows a lane per repo with each card under its status', () => {
    show({
      state: 'ok',
      view: view({
        lanes: [
          {
            repo: 'lynx',
            cards: [
              card({
                waiting: [3],
                reason: 'deploy failed',
                status: 'blocked',
                plans: ['https://claude.ai/artifact/P'],
                pulls: [
                  {
                    url: 'https://github.com/hokita/lynx/pull/7',
                    number: 7,
                    state: 'merged',
                    draft: false,
                    codex: null,
                    ci: 'passing',
                    deploy: 'failed',
                  },
                ],
              }),
            ],
          },
          { repo: null, cards: [card({ id: 'task:1:', title: 'Audit all', status: 'planned' })] },
        ],
      }),
    })

    const lynx = screen.getByRole('region', { name: 'lynx' })
    const blocked = within(lynx).getByRole('group', { name: 'Blocked' })
    expect(within(blocked).getByText('Add search')).toBeInTheDocument()
    expect(within(blocked).getByText('needs you 3')).toBeInTheDocument()
    expect(within(blocked).getByText('deploy failed')).toBeInTheDocument()
    expect(within(blocked).getByRole('link', { name: '#7 deploy failed' })).toHaveAttribute(
      'href',
      'https://github.com/hokita/lynx/pull/7'
    )
    expect(within(blocked).getByRole('link', { name: 'Plan' })).toBeInTheDocument()
    const general = screen.getByRole('region', { name: 'General' })
    expect(within(general).getByRole('group', { name: 'Planned' })).toHaveTextContent('Audit all')
  })

  it('opens the session pane from a worker chip', async () => {
    const { onOpenSession } = show({
      state: 'ok',
      view: view({
        lanes: [
          {
            repo: 'lynx',
            cards: [card({ worker: { address: 't4', name: 'x', status: 'working' } })],
          },
        ],
      }),
    })

    await userEvent.click(screen.getByRole('button', { name: 't4 working' }))

    expect(onOpenSession).toHaveBeenCalledWith('t4')
  })

  it('names the worker without a link when sessions cannot be opened', () => {
    show(
      {
        state: 'ok',
        view: view({
          lanes: [
            {
              repo: 'lynx',
              cards: [card({ worker: { address: 't4', name: 'x', status: 'working' } })],
            },
          ],
        }),
      },
      true
    )

    expect(screen.queryByRole('button', { name: 't4 working' })).toBeNull()
    expect(screen.getByText('t4 working')).toBeInTheDocument()
  })

  it('marks a blocked worker as needing attention', () => {
    show({
      state: 'ok',
      view: view({
        lanes: [
          {
            repo: 'lynx',
            cards: [card({ worker: { address: 't4', name: 'x', status: 'blocked' } })],
          },
        ],
      }),
    })

    expect(screen.getByRole('button', { name: 't4 blocked' })).toHaveClass('pill-error')
  })

  it('shows three merged or deployed cards per column until asked for the rest', async () => {
    const deployed = Array.from({ length: 5 }, (_, i) =>
      card({ id: `pull:${i}`, title: `Shipped ${i}`, status: 'deployed' })
    )
    show({ state: 'ok', view: view({ lanes: [{ repo: 'lynx', cards: deployed }] }) })
    const column = screen.getByRole('group', { name: 'Deployed' })
    expect(within(column).getAllByText(/^Shipped/)).toHaveLength(3)

    await userEvent.click(within(column).getByRole('button', { name: 'Show 2 more' }))

    expect(within(column).getAllByText(/^Shipped/)).toHaveLength(5)
  })

  it('reports sources that are missing, invalid or unreachable', () => {
    show({
      state: 'ok',
      view: view({
        sources: [
          { source: 'tasks', state: 'missing', path: '/o/TASKS.md' },
          { source: 'waiting', state: 'ok', checkedAt: 2 },
          { source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: 9 },
        ],
      }),
    })

    expect(screen.getAllByRole('status').map((banner) => banner.textContent)).toEqual([
      'TASKS.md not found at /o/TASKS.md',
      'GitHub not reachable (HTTP 502) — showing data from at 9',
    ])
  })

  it('says when each source was last read and which repos are quiet', () => {
    show({ state: 'ok', view: view({ quiet: ['heron', 'otter'] }) })

    expect(screen.getByText('Nothing open: heron, otter')).toBeInTheDocument()
    expect(
      screen.getByText('TASKS.md read at 1 · WAITING.json read at 2 · GitHub read at 3')
    ).toBeInTheDocument()
  })

  it('says so when there is nothing to show', () => {
    show({ state: 'ok', view: view({ lanes: [] }) })

    expect(screen.getByText('No active tasks, pull requests or workers')).toBeInTheDocument()
  })

  it('keeps the last view under a banner when the server is lost', () => {
    show({ state: 'lost', view: view() })

    expect(screen.getByRole('status')).toHaveTextContent('Meerkat server not reachable — retrying')
    expect(screen.getByText('Add search')).toBeInTheDocument()
  })
})
