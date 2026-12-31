import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { TimelineLane, TimelineView } from '../shared/timeline'
import { TimelineBoard } from './Timeline'
import type { TimelineFilters } from './timelineFilters'
import type { TimelineState } from './useTimeline'

const at = (day: number, hour = 12, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString()
const NOW = new Date(2026, 11, 30, 15, 20).getTime()
const clock = (ms: number): string => `at ${ms}`

const corgi: TimelineLane = {
  repo: 'corgi',
  landings: [
    {
      id: 'l1',
      at: at(30, 9, 5),
      sha: 'abcdef1234',
      kind: 'pr_merge',
      url: 'https://c/abcdef1234',
    },
    { id: 'l2', at: at(30, 10, 15), sha: '9876543210', kind: 'push', url: 'https://c/9876543210' },
    { id: 'l3', at: at(28, 8), sha: '5555555555', kind: 'push', url: 'https://c/5555555555' },
  ],
  deploys: [
    {
      id: 'd1',
      at: at(30, 10, 20),
      workflow: 'Deploy Frontend',
      result: 'failed',
      url: 'https://r/1',
      sha: '4444444444',
    },
  ],
  tasks: [
    { date: '2026-12-30', title: 'Add search', status: 'done', open: false },
    { date: '2026-12-29', title: 'Fix login', status: 'waiting for user', open: true },
  ],
}

const lynx: TimelineLane = {
  repo: 'lynx',
  landings: [{ id: 'x1', at: at(27, 9), sha: '1111111111', kind: 'push', url: 'https://l/1' }],
  deploys: [
    {
      id: 'x2',
      at: at(27, 9, 5),
      workflow: 'Deploy',
      result: 'success',
      url: 'https://r/2',
      sha: '1111111111',
    },
  ],
  tasks: [],
}

const view: TimelineView = {
  since: at(1),
  lanes: [corgi, lynx],
  sources: [
    { source: 'tasks', state: 'ok', changedAt: 1 },
    { source: 'github', state: 'ok', checkedAt: 2 },
  ],
}

const WEEK: TimelineFilters = { range: '7d', repo: null }

function show(
  timeline: TimelineState = { state: 'ok', view },
  filters: TimelineFilters = WEEK,
  onFilters = vi.fn()
) {
  render(
    <TimelineBoard
      timeline={timeline}
      filters={filters}
      onFilters={onFilters}
      now={NOW}
      clock={clock}
    />
  )
  return onFilters
}

function detail(): HTMLElement {
  return screen.getByRole('region', { name: /^(corgi|lynx|General), / })
}

describe('TimelineBoard', () => {
  it('shows one loading line before the first answer', () => {
    show({ state: 'loading' })

    expect(screen.getByRole('status')).toHaveTextContent('Loading timeline')
  })

  it('sums what is in range in the heading', () => {
    show()

    expect(
      screen.getByRole('heading', { name: '4 landings and 2 deploys in 7 days, 1 deploy failed' })
    ).toBeInTheDocument()
  })

  it('gives each repo a lane with one button per day, named by what happened', () => {
    show()

    const lane = screen.getByRole('group', { name: 'corgi' })
    const days = within(lane).getAllByRole('button')
    expect(days).toHaveLength(7)
    expect(days[6]).toHaveAccessibleName(
      'corgi, Wed Dec 30: 2 landings, 1 deploy, a deploy failed, 1 task finished'
    )
    expect(days[3]).toHaveAccessibleName('corgi, Sun Dec 27: nothing')
    expect(screen.getByRole('group', { name: 'lynx' })).toBeInTheDocument()
  })

  it('opens no day until one is chosen, then lists it, and closes it when chosen again', async () => {
    show()
    expect(screen.queryByRole('region')).toBeNull()
    const days = within(screen.getByRole('group', { name: 'corgi' })).getAllByRole('button')
    const wednesday = days[6]
    if (wednesday === undefined) throw new Error('no Wednesday button')
    expect(wednesday).toHaveAttribute('tabindex', '0')

    await userEvent.click(wednesday)

    const panel = detail()
    expect(panel).toHaveAccessibleName('corgi, Wed Dec 30')
    expect(wednesday).toHaveAttribute('aria-pressed', 'true')
    const items = within(panel)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(items).toEqual([
      '10:20Deploy Frontend failed',
      '10:15Push 9876543',
      '09:05PR merge abcdef1',
      'waiting for youFix login',
      'doneAdd search',
    ])
    expect(within(panel).getByRole('link', { name: '9876543' })).toHaveAttribute(
      'href',
      'https://c/9876543210'
    )

    await userEvent.click(wednesday)
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('shows twelve events of a busy day until asked for the rest', async () => {
    const busy: TimelineLane = {
      ...lynx,
      landings: Array.from({ length: 15 }, (_, i) => ({
        id: `b${i}`,
        at: at(27, 8, i),
        sha: `sha${String(i).padStart(4, '0')}`,
        kind: 'push' as const,
        url: `https://l/${i}`,
      })),
      deploys: [],
    }
    show({ state: 'ok', view: { ...view, lanes: [busy] } })
    const [, , , sunday] = within(screen.getByRole('group', { name: 'lynx' })).getAllByRole(
      'button'
    )
    if (sunday === undefined) throw new Error('no Sunday button')

    await userEvent.click(sunday)
    expect(within(detail()).getAllByRole('listitem')).toHaveLength(12)
    await userEvent.click(within(detail()).getByRole('button', { name: 'Show 3 more' }))

    expect(within(detail()).getAllByRole('listitem')).toHaveLength(15)
  })

  it('shows another day when its button is chosen', async () => {
    show()

    const [, , , sunday] = within(screen.getByRole('group', { name: 'lynx' })).getAllByRole(
      'button'
    )
    if (sunday === undefined) throw new Error('no Sunday button')
    await userEvent.click(sunday)

    expect(detail()).toHaveAccessibleName('lynx, Sun Dec 27')
    expect(within(detail()).getByText('Deploy succeeded')).toBeInTheDocument()
  })

  it('moves along a lane with the arrow keys', async () => {
    show()
    const days = within(screen.getByRole('group', { name: 'corgi' })).getAllByRole('button')

    days[6]?.focus()
    await userEvent.keyboard('{Enter}{ArrowLeft}{ArrowLeft}')

    expect(days[4]).toHaveFocus()
    expect(detail()).toHaveAccessibleName('corgi, Mon Dec 28')
    expect(within(detail()).getByRole('listitem')).toHaveTextContent('08:00Push 5555555')
  })

  it('changes the range and the repo through its filters', async () => {
    const onFilters = show()

    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Repo' }), 'lynx')

    expect(onFilters).toHaveBeenCalledWith({ range: 'today', repo: null })
    expect(onFilters).toHaveBeenCalledWith({ range: '7d', repo: 'lynx' })
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows only the chosen repo', () => {
    show({ state: 'ok', view }, { range: '7d', repo: 'lynx' })

    expect(screen.queryByRole('group', { name: 'corgi' })).toBeNull()
    expect(screen.getByRole('group', { name: 'lynx' })).toBeInTheDocument()
  })

  it('splits today into hours', () => {
    show({ state: 'ok', view }, { range: 'today', repo: null })

    expect(
      screen.getByRole('heading', { name: '2 landings and 1 deploy today, 1 deploy failed' })
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'corgi' })).getAllByRole('button')
    ).toHaveLength(24)
  })

  it('says so when nothing happened in the range', () => {
    show({ state: 'ok', view: { ...view, lanes: [lynx] } }, { range: 'today', repo: null })

    expect(screen.getByText('Nothing landed, deployed or logged today')).toBeInTheDocument()
  })

  it('reports an unreachable GitHub and a lost server, and when sources were read', () => {
    show({
      state: 'lost',
      view: {
        ...view,
        sources: [
          { source: 'tasks', state: 'ok', changedAt: 1 },
          { source: 'github', state: 'unreachable', error: 'corgi: HTTP 502', checkedAt: 2 },
        ],
      },
    })

    expect(screen.getByText('Meerkat server not reachable — retrying')).toBeInTheDocument()
    expect(
      screen.getByText('GitHub not reachable (corgi: HTTP 502) — showing data from at 2')
    ).toBeInTheDocument()
    expect(screen.getByText('TASKS.md changed at 1')).toBeInTheDocument()
  })

  it('says GitHub is still being read', () => {
    show({
      state: 'ok',
      view: { ...view, sources: [{ source: 'github', state: 'loading' }] },
    })

    expect(screen.getByRole('status')).toHaveTextContent('Reading landings and deploys from GitHub')
  })
})
