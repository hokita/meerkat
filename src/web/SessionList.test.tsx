import { act, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardView, Card } from '../shared/types'
import { Banners } from './Banners'
import { useNow } from './elapsed'
import { SessionList, needsSummary, shownBoard } from './SessionList'

const now = 1_000_000_000

function card(overrides: Partial<Card> = {}): Card {
  return {
    address: 't7',
    where: 'api / 2',
    name: 'refactor auth',
    repo: 'acme/api',
    title: 'claude: fixing tests',
    status: 'working',
    since: now - 60_000,
    sinceIsLowerBound: false,
    progress: null,
    agent: 'claude-code',
    statusEpoch: 0,
    lastReply: null,
    question: null,
    ...overrides,
  }
}

const empty: BoardView = { waiting: [], done: [], working: [], idle: [] }

function renderList(board: BoardView | null, options: { at?: number; stale?: boolean } = {}) {
  const onOpen = vi.fn()
  const view = render(
    <SessionList
      board={board}
      now={options.at ?? now}
      stale={options.stale ?? false}
      selected={null}
      onOpen={onOpen}
    />
  )
  return { onOpen, ...view }
}

describe('SessionList', () => {
  it('renders four groups in order with count badges', () => {
    renderList({
      waiting: [
        card({ address: 'a', status: 'blocked' }),
        card({ address: 'b', status: 'blocked' }),
      ],
      done: [card({ address: 'c', status: 'done' })],
      working: [card()],
      idle: [],
    })
    const regions = screen.getAllByRole('region')
    expect(regions.map((region) => region.querySelector('h2 > span')?.textContent)).toEqual([
      'Waiting for you',
      'Done',
      'Working',
      'Idle',
    ])
    expect(regions.map((region) => region.querySelector('.badge')?.textContent)).toEqual([
      '2',
      '1',
      '1',
      '0',
    ])
  })

  it('lists each group as rows', () => {
    renderList({ ...empty, working: [card(), card({ address: 't8', name: 'second' })] })
    const working = screen.getByRole('region', { name: 'Working' })
    expect(within(working).getAllByRole('listitem')).toHaveLength(2)
  })

  it('shows only the name, title and age on a row', () => {
    renderList({
      ...empty,
      working: [
        card({
          progress: { text: 'Parser tests pass.', since: now, sinceIsLowerBound: false },
          lastReply: { summary: 'Answered "Yes"', at: now, epoch: 0 },
        }),
      ],
    })
    const row = screen.getByRole('button', { name: /refactor auth/ })
    expect(row).toHaveClass('row')
    expect([...row.children].map((child) => child.textContent)).toEqual([
      'refactor auth',
      'claude: fixing tests',
      '1m',
    ])
  })

  it('shows the question of a waiting row under its name', () => {
    renderList({
      ...empty,
      waiting: [card({ status: 'blocked', question: 'Bash command: Do you want to proceed?' })],
    })
    const row = screen.getByRole('button', { name: /refactor auth/ })
    expect([...row.children].map((child) => child.textContent)).toEqual([
      'refactor auth',
      'claude: fixing tests',
      'Bash command: Do you want to proceed?',
      '1m',
    ])
  })

  it.each([
    ['blocked', 'waiting'],
    ['done', 'done'],
    ['idle', 'idle'],
    ['working', 'working'],
    ['unknown', 'idle'],
  ] as const)('shows no status pill on a %s row', (status, group) => {
    const { container } = renderList({ ...empty, [group]: [card({ status })] })
    expect(container.querySelector('.pill')).toBeNull()
    expect(screen.queryByText(status)).toBeNull()
  })

  it('marks an error row with an error pill', () => {
    renderList({ ...empty, waiting: [card({ status: 'error' })] })
    expect(screen.getByText('error')).toHaveClass('pill', 'pill-error')
  })

  it('shows (unnamed) for sessions without a name', () => {
    renderList({ ...empty, idle: [card({ name: null, status: 'idle' })] })
    expect(screen.getByText('(unnamed)')).toBeInTheDocument()
  })

  it('ticks elapsed time when now advances', () => {
    const board = { ...empty, working: [card()] }
    const { rerender } = renderList(board)
    expect(screen.getByText('1m')).toBeInTheDocument()
    rerender(
      <SessionList
        board={board}
        now={now + 60_000}
        stale={false}
        selected={null}
        onOpen={() => {}}
      />
    )
    expect(screen.getByText('2m')).toBeInTheDocument()
  })

  it('calls onOpen on click and on Enter', async () => {
    const user = userEvent.setup()
    const { onOpen } = renderList({ ...empty, working: [card()] })
    await user.click(screen.getByRole('button', { name: /refactor auth/ }))
    expect(onOpen).toHaveBeenLastCalledWith('t7')
    onOpen.mockClear()
    screen.getByRole('button', { name: /refactor auth/ }).focus()
    await user.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith('t7')
  })

  it('shows a loading skeleton with the four group headings instead of the empty message', () => {
    const { container } = renderList(null)
    expect(screen.getByRole('status')).toHaveTextContent('Loading sessions…')
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    ).toEqual(['Waiting for you', 'Done', 'Working', 'Idle'])
    expect(container.querySelectorAll('.row-skeleton')).toHaveLength(4)
    expect(screen.queryByText(/No agent sessions yet/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows one message instead of four empty groups when there are no sessions', () => {
    renderList(empty)
    expect(
      screen.getByText('No agent sessions yet. One appears here when Herdr reports its status.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('shows Nothing here only in the empty groups of a list with sessions', () => {
    renderList({ ...empty, working: [card()] })
    expect(screen.getAllByText('Nothing here')).toHaveLength(3)
  })

  it('marks rows data-stale when stale and leaves them enabled', async () => {
    const { onOpen } = renderList({ ...empty, working: [card()] }, { stale: true })
    const row = screen.getByRole('button', { name: /refactor auth/ })
    expect(row).toHaveAttribute('data-stale', 'true')
    expect(row).not.toHaveAttribute('aria-disabled')
    await userEvent.click(row)
    expect(onOpen).toHaveBeenCalledWith(card().address)
  })
})

describe('needsSummary', () => {
  it('has no summary when there are no sessions, since the list already says so', () => {
    expect(needsSummary(empty)).toBeNull()
  })

  it('counts the sessions waiting for you and the working ones', () => {
    expect(
      needsSummary({ ...empty, waiting: [card(), card()], working: [card(), card(), card()] })
    ).toBe('2 need you · 3 working')
  })

  it('uses the singular for one waiting session and leaves out zero working', () => {
    expect(needsSummary({ ...empty, waiting: [card()] })).toBe('1 needs you')
  })

  it('says nothing needs you when nothing waits', () => {
    expect(needsSummary({ ...empty, idle: [card()] })).toBe('Nothing needs you')
    expect(needsSummary({ ...empty, working: [card()], done: [card()] })).toBe(
      'Nothing needs you · 1 working'
    )
  })
})

describe('Banners', () => {
  it('shows the herdr banner', () => {
    render(<Banners herdr="disconnected" stream="open" />)
    expect(
      screen.getByText('Herdr is not reachable — showing last known state')
    ).toBeInTheDocument()
  })

  it('shows the stream banner', () => {
    render(<Banners herdr="connected" stream="lost" />)
    expect(screen.getByText('Meerkat server not reachable — retrying')).toBeInTheDocument()
  })

  it('shows no herdr banner while connecting', () => {
    const { container } = render(<Banners herdr="connecting" stream="open" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing otherwise', () => {
    const { container } = render(<Banners herdr="connected" stream="open" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('useNow', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('advances on the interval and clears it on unmount', () => {
    vi.useFakeTimers()
    vi.setSystemTime(5_000)
    const { result, unmount } = renderHook(() => useNow(1000))
    expect(result.current).toBe(5_000)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current).toBe(6_000)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('shownBoard', () => {
  it('has nothing to show until Herdr has answered once', () => {
    expect(shownBoard(empty, null)).toBeNull()
    expect(shownBoard(empty, 'connecting')).toBeNull()
    expect(shownBoard(null, 'connected')).toBeNull()
  })

  it('shows the board once Herdr is connected or known to be down', () => {
    expect(shownBoard(empty, 'connected')).toBe(empty)
    expect(shownBoard(empty, 'disconnected')).toBe(empty)
  })
})
