import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ProjectCard, ProjectsView, Stage } from '../shared/projects'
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

function view(cards: ProjectCard[], overrides: Partial<ProjectsView> = {}): ProjectsView {
  return {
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
        card({ id: 'waiting:2', title: 'Pick a name', stage: 'todo', repo: null }),
      ]),
    })

    expect(within(lane('To do 1')).getByText('Pick a name')).toBeInTheDocument()
    expect(within(lane('In development 1')).getByText('lynx-fix')).toBeInTheDocument()
    expect(within(lane('Test 0')).queryAllByRole('listitem')).toHaveLength(0)
    expect(within(lane('Review 1')).getByText('Add search')).toBeInTheDocument()
    expect(within(lane('Done 0')).getByText('Nothing here')).toBeInTheDocument()
  })

  it('shows the repo, the reason pill and what waits for the user', () => {
    show({
      state: 'ok',
      view: view([
        card({
          pill: { text: 'CI failed', tone: 'bad' },
          waiting: [{ n: 4, text: 'Pick a map style' }],
          link: 'https://claude.ai/artifact/L',
          plans: ['https://claude.ai/artifact/P'],
        }),
      ]),
    })
    const item = within(lane('Review 1')).getByRole('listitem')

    expect(within(item).getByText('lynx')).toBeInTheDocument()
    expect(within(item).getByText('CI failed')).toHaveClass('pill-bad')
    expect(within(item).getByText('needs you 4')).toHaveClass('pill-attention')
    expect(within(item).getByText('Pick a map style')).toBeInTheDocument()
    expect(within(item).getByRole('link', { name: 'Link' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/L'
    )
    expect(within(item).getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      'https://claude.ai/artifact/P'
    )
  })

  it('does not repeat the text of a waiting card under its title', () => {
    show({
      state: 'ok',
      view: view([
        card({
          id: 'waiting:2',
          title: 'Pick a name',
          stage: 'todo',
          waiting: [{ n: 2, text: 'Pick a name' }],
        }),
      ]),
    })

    expect(screen.getAllByText('Pick a name')).toHaveLength(1)
    expect(screen.getByText('needs you 2')).toBeInTheDocument()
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
      'done'
    )

    expect(onMove).toHaveBeenCalledWith(ticket, 'done')
    const menu = screen.getByRole('combobox', { name: 'Move Stage lanes to' })
    expect(
      within(menu)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Move', 'To do', 'In development', 'Test', 'Done'])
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
    fireEvent.dragOver(lane('Test 0'), { dataTransfer })
    fireEvent.drop(lane('Test 0'), { dataTransfer })

    expect(onMove).toHaveBeenCalledWith(worker, 'test')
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
