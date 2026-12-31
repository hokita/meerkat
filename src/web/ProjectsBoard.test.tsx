import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ProjectCard, ProjectsView, Stage } from '../shared/projects'
import type { WaitingCard } from '../shared/waiting'
import { ProjectsBoard } from './ProjectsBoard'
import type { ProjectsState } from './useProjects'

function card(overrides: Partial<ProjectCard> = {}): ProjectCard {
  return {
    id: 'task:0:lynx',
    title: 'Add search',
    stage: 'review',
    repo: 'lynx',
    pill: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: null,
    ticket: null,
    link: null,
    date: '2026-12-20',
    ...overrides,
  }
}

function item(overrides: Partial<WaitingCard> = {}): WaitingCard {
  return {
    n: 52,
    title: 'Add the SwitchBot secrets',
    project: 'gecko',
    options: null,
    recommendation: null,
    impact: null,
    detail: null,
    ticket: null,
    link: null,
    since: '2026-12-30',
    ...overrides,
  }
}

function view(cards: ProjectCard[], overrides: Partial<ProjectsView> = {}): ProjectsView {
  return {
    waiting: [],
    cards,
    herdr: 'connected',
    sources: [
      { source: 'tasks', state: 'ok', changedAt: 1 },
      { source: 'github', state: 'ok', checkedAt: 3 },
    ],
    ...overrides,
  }
}

interface ShowOptions {
  readOnly?: boolean
  onMove?: (card: ProjectCard, stage: Stage) => Promise<string | null>
}

function show(projects: ProjectsState, options: ShowOptions = {}) {
  const onOpenSession = vi.fn()
  const onMove = options.onMove ?? vi.fn().mockResolvedValue(null)
  if (options.readOnly === true) {
    render(<ProjectsBoard projects={projects} clock={(ms) => `at ${ms}`} />)
  } else {
    render(
      <ProjectsBoard
        projects={projects}
        onOpenSession={onOpenSession}
        onMove={onMove}
        clock={(ms) => `at ${ms}`}
      />
    )
  }
  return { onOpenSession, onMove }
}

function lane(name: string): HTMLElement {
  return screen.getByRole('region', { name })
}

const worker = card({
  id: 'session:t3',
  title: 'lynx-fix',
  stage: 'dev',
  worker: {
    address: 't3',
    name: 'lynx-fix',
    status: 'working',
    since: Date.now() - 2 * 60_000,
    sinceIsLowerBound: false,
  },
  pill: { text: 'checks running', tone: 'plain' },
})

describe('ProjectsBoard', () => {
  it('shows one loading line before the first view', () => {
    show({ state: 'loading' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading projects')
  })

  it('puts every card in the lane of its stage, with a count in each heading', () => {
    show({
      state: 'ok',
      view: view([
        worker,
        card(),
        card({ id: 'ticket:k2', title: 'Pick a name', stage: 'todo', repo: null }),
        card({ id: 'ticket:k10', title: 'Golden hour', stage: 'pre-deploy' }),
      ]),
    })

    expect(within(lane('To do 1')).getByText('Pick a name')).toBeInTheDocument()
    expect(within(lane('In development 1')).getByText('lynx-fix')).toBeInTheDocument()
    expect(within(lane('Test 0')).queryAllByRole('listitem')).toHaveLength(0)
    expect(within(lane('Review 1')).getByText('Add search')).toBeInTheDocument()
    expect(within(lane('Pre-deploy 1')).getByText('Golden hour')).toBeInTheDocument()
    expect(within(lane('Deploying 0')).getByText('Nothing here')).toBeInTheDocument()
    expect(within(lane('Done 0')).getByText('Nothing here')).toBeInTheDocument()
    expect(
      within(screen.getByRole('navigation', { name: 'Lanes' }))
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual([
      'To do 1',
      'In development 1',
      'Test 0',
      'Review 1',
      'Pre-deploy 1',
      'Deploying 0',
      'Done 0',
    ])
  })

  it('shows the repo, the reason pill and what waits for the user', () => {
    show({
      state: 'ok',
      view: view([
        card({
          pill: { text: 'CI failed', tone: 'bad' },
          waiting: [4],
          link: 'https://claude.ai/artifact/L',
          plans: ['https://claude.ai/artifact/P'],
        }),
      ]),
    })
    const item = within(lane('Review 1')).getByRole('listitem')

    expect(within(item).getByText('lynx')).toBeInTheDocument()
    expect(within(item).getByText('CI failed')).toHaveClass('pill-bad')
    expect(within(item).getByRole('link', { name: 'needs you 4' })).toHaveAttribute(
      'href',
      '#waiting-4'
    )
    expect(within(item).getByRole('link', { name: 'Link' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/L'
    )
    expect(within(item).getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/P'
    )
  })

  it('lists everything waiting for the user above the lanes, by number', () => {
    show({
      state: 'ok',
      view: view([], {
        waiting: [
          item({
            n: 82,
            title: 'Switch the source of truth?',
            project: 'meerkat',
            options: ['Switch now', 'Keep WAITING.json'],
            recommendation: '1: one writer',
            impact: 'The orchestrator changes commands',
            ticket: 'k32',
            link: 'https://claude.ai/artifact/Q',
            detail: 'Run the migration',
          }),
        ],
      }),
    })
    const section = screen.getByRole('region', { name: 'Waiting for your reply 1' })
    const entry = within(section).getAllByRole('listitem')[0]
    if (entry === undefined) throw new Error('no card')

    expect(entry).toHaveAttribute('id', 'waiting-82')
    expect(within(entry).getByText('82')).toBeInTheDocument()
    expect(within(entry).getByText('meerkat')).toBeInTheDocument()
    expect(within(entry).getByText('since Dec 30')).toBeInTheDocument()
    expect(within(entry).getByText('Switch the source of truth?')).toBeInTheDocument()
    expect(
      within(entry)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['Switch now', 'Keep WAITING.json'])
    expect(within(entry).getByText('1: one writer')).toBeInTheDocument()
    expect(within(entry).getByText('The orchestrator changes commands')).toBeInTheDocument()
    expect(within(entry).getByText('Run the migration')).not.toBeVisible()
    expect(within(entry).getByText('Ticket k32')).toBeInTheDocument()
    expect(within(entry).getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/Q'
    )
  })

  it('marks fields nobody recorded, and drops Recommended for an action', () => {
    show({
      state: 'ok',
      view: view([], {
        waiting: [item({ n: 3, since: null }), item({ n: 30, options: [], impact: 'TV waits' })],
      }),
    })
    const section = screen.getByRole('region', { name: 'Waiting for your reply 2' })
    const [unknown, action] = section.querySelectorAll('.waiting-card')
    if (!(unknown instanceof HTMLElement) || !(action instanceof HTMLElement)) {
      throw new Error('two cards expected')
    }

    expect(within(unknown).getAllByText('Not recorded')).toHaveLength(3)
    expect(within(unknown).queryByText(/^since/)).toBeNull()
    expect(within(action).getByText('None: one action to do')).toBeInTheDocument()
    expect(within(action).queryByText('Recommended')).toBeNull()
    expect(within(action).queryByText('Not recorded')).toBeNull()
  })

  it('keeps the waiting section when nothing waits', () => {
    show({ state: 'ok', view: view([]) })
    const section = screen.getByRole('region', { name: 'Waiting for your reply 0' })
    expect(section).toHaveTextContent('Nothing is waiting for your reply.')
  })

  it('opens the session pane from a worker chip, and names the worker without a link read-only', async () => {
    const { onOpenSession } = show({ state: 'ok', view: view([worker]) })
    await userEvent.click(screen.getByRole('button', { name: 't3 working · 2m' }))
    expect(onOpenSession).toHaveBeenCalledWith('t3')
  })

  it('animates the mark only on a worker that is working now', () => {
    const asking = card({
      id: 'session:t4',
      title: 'Asks',
      worker: {
        address: 't4',
        name: 'ask',
        status: 'blocked',
        since: Date.now(),
        sinceIsLowerBound: false,
      },
    })
    show({ state: 'ok', view: view([worker, asking]) }, { readOnly: true })

    const marks = [...document.querySelectorAll('.activity')].map((mark) => mark.className)
    expect(marks).toEqual(['activity activity-working', 'activity activity-blocked'])
    expect(screen.getByText('t4 waiting for input · 0s')).toBeInTheDocument()
  })

  it('offers no moves on the read-only view', () => {
    show({ state: 'ok', view: view([worker]) }, { readOnly: true })

    expect(screen.getByText('t3 working · 2m').closest('.worker-chip')?.tagName).toBe('SPAN')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByRole('listitem')).not.toHaveAttribute('draggable', 'true')
  })

  it('moves a ticket or worker card from its Move to menu', async () => {
    const ticket = card({ id: 'ticket:k1', ticket: 'k1', title: 'Stage lanes' })
    const { onMove } = show({
      state: 'ok',
      view: view([ticket, worker, card({ id: 'pull:x', title: 'PR' })]),
    })

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Move Stage lanes to' }),
      'pre-deploy'
    )

    expect(onMove).toHaveBeenCalledWith(ticket, 'pre-deploy')
    const menu = screen.getByRole('combobox', { name: 'Move Stage lanes to' })
    expect(
      within(menu)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Move', 'To do', 'In development', 'Test', 'Pre-deploy', 'Deploying', 'Done'])
    expect(screen.getByRole('combobox', { name: 'Move lynx-fix to' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Move PR to' })).toBeNull()
  })

  it('pins a worker card once, even when it is moved again before the board catches up', async () => {
    const { onMove } = show({ state: 'ok', view: view([worker]) })
    const menu = screen.getByRole('combobox', { name: 'Move lynx-fix to' })

    await userEvent.selectOptions(menu, 'test')
    await userEvent.selectOptions(menu, 'review')

    expect(onMove).toHaveBeenCalledTimes(1)
  })

  it('lets a worker card move again when pinning it failed', async () => {
    const onMove = vi.fn().mockResolvedValue('Could not move lynx-fix: Meerkat is not reachable')
    show({ state: 'ok', view: view([worker]) }, { onMove })
    const menu = screen.getByRole('combobox', { name: 'Move lynx-fix to' })

    await userEvent.selectOptions(menu, 'test')
    await screen.findByRole('alert')
    await userEvent.selectOptions(menu, 'review')

    expect(onMove).toHaveBeenCalledTimes(2)
  })

  it('moves a card dropped on another lane', () => {
    const { onMove } = show({ state: 'ok', view: view([worker]) })
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }

    fireEvent.dragStart(screen.getByRole('listitem'), { dataTransfer })
    fireEvent.dragOver(lane('Deploying 0'), { dataTransfer })
    fireEvent.drop(lane('Deploying 0'), { dataTransfer })

    expect(onMove).toHaveBeenCalledWith(worker, 'deploying')
  })

  it('ignores a drop on the lane the card is already in', () => {
    const { onMove } = show({ state: 'ok', view: view([worker]) })
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }

    fireEvent.dragStart(screen.getByRole('listitem'), { dataTransfer })
    fireEvent.drop(lane('In development 1'), { dataTransfer })

    expect(onMove).not.toHaveBeenCalled()
  })

  it('says why a move failed', async () => {
    show(
      { state: 'ok', view: view([worker]) },
      { onMove: vi.fn().mockResolvedValue('Could not move lynx-fix: Meerkat is not reachable') }
    )

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Move lynx-fix to' }),
      'review'
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not move lynx-fix: Meerkat is not reachable'
    )
  })

  it('jumps to a lane from the lane bar', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    show({ state: 'ok', view: view([worker]) })

    await userEvent.click(screen.getByRole('button', { name: 'In development 1' }))

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('shows five done cards until asked for the rest', async () => {
    const done = Array.from({ length: 7 }, (_, i) =>
      card({ id: `pull:${i}`, title: `Done ${i}`, stage: 'done' })
    )
    show({ state: 'ok', view: view(done) })

    expect(within(lane('Done 7')).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
    expect(within(lane('Done 7')).getAllByRole('listitem')).toHaveLength(7)
  })

  it('reports sources that are missing or broken, and when each changed or was read', () => {
    show({
      state: 'ok',
      view: view([], {
        sources: [
          { source: 'tasks', state: 'ok', changedAt: 1 },
          { source: 'tickets', state: 'invalid', error: 'not JSON' },
        ],
      }),
    })

    expect(screen.getByText(/tickets.json is not valid \(not JSON\)/)).toBeInTheDocument()
    expect(screen.getByText('TASKS.md changed at 1')).toBeInTheDocument()
  })

  it('keeps the last view under a banner when the stream is lost', () => {
    show({ state: 'lost', view: view([worker]) })

    expect(screen.getByText('Meerkat server not reachable — retrying')).toBeInTheDocument()
    expect(screen.getByText('lynx-fix')).toBeInTheDocument()
  })
})
