import { act, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardView, Card } from '../shared/types'
import { Banners } from './Banners'
import { Board, shownBoard } from './Board'
import { useNow } from './elapsed'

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
    ...overrides,
  }
}

const empty: BoardView = { waiting: [], done: [], working: [], idle: [] }

describe('Board', () => {
  it('renders four regions in order with count badges', () => {
    const board: BoardView = {
      waiting: [
        card({ address: 'a', status: 'blocked' }),
        card({ address: 'b', status: 'blocked' }),
      ],
      done: [card({ address: 'c', status: 'done' })],
      working: [card()],
      idle: [],
    }
    render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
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

  it('shows the card fields', () => {
    render(
      <Board board={{ ...empty, working: [card()] }} now={now} stale={false} onOpen={() => {}} />
    )
    const button = screen.getByRole('button', { name: /refactor auth/ })
    expect(within(button).getByText('refactor auth')).toBeInTheDocument()
    expect(within(button).getByText('acme/api')).toBeInTheDocument()
    expect(within(button).getByText('claude: fixing tests')).toBeInTheDocument()
    expect(within(button).getByText('t7 · api / 2')).toBeInTheDocument()
    expect(within(button).getByText('working')).toBeInTheDocument()
    expect(within(button).getByText('1m')).toBeInTheDocument()
  })

  it('hides the repo when the Herdr label already starts with it', () => {
    render(
      <Board
        board={{ ...empty, working: [card({ repo: 'api', where: 'api / 2' })] }}
        now={now}
        stale={false}
        onOpen={() => {}}
      />
    )
    const button = screen.getByRole('button', { name: /refactor auth/ })
    expect(within(button).queryByText('api')).not.toBeInTheDocument()
    expect(within(button).getByText('t7 · api / 2')).toBeInTheDocument()
  })

  it('keeps the repo when the Herdr label only shares a prefix with it', () => {
    render(
      <Board
        board={{ ...empty, working: [card({ repo: 'api', where: 'api-docs / 1' })] }}
        now={now}
        stale={false}
        onOpen={() => {}}
      />
    )
    const button = screen.getByRole('button', { name: /refactor auth/ })
    expect(within(button).getByText('api')).toBeInTheDocument()
  })

  it('shows (unnamed) for sessions without a name', () => {
    render(
      <Board
        board={{ ...empty, idle: [card({ name: null, status: 'idle' })] }}
        now={now}
        stale={false}
        onOpen={() => {}}
      />
    )
    expect(screen.getByText('(unnamed)')).toBeInTheDocument()
  })

  it('ticks elapsed time when now advances', () => {
    const board = { ...empty, working: [card()] }
    const { rerender } = render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('1m')).toBeInTheDocument()
    rerender(<Board board={board} now={now + 60_000} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('2m')).toBeInTheDocument()
  })

  function renderWorking(c: Card, at = now) {
    const board = { ...empty, working: [c] }
    const view = render(<Board board={board} now={at} stale={false} onOpen={() => {}} />)
    return { board, ...view }
  }

  it('shows the progress sentence and its age', () => {
    renderWorking(
      card({
        progress: { text: 'Parser tests pass.', since: now - 12_000, sinceIsLowerBound: false },
      })
    )
    expect(screen.getByText('Parser tests pass.')).toHaveClass('card-progress')
    expect(screen.getByText('updated 12s ago')).toBeInTheDocument()
  })

  it('marks a first-seen age as a lower bound', () => {
    renderWorking(
      card({ progress: { text: 'Working.', since: now - 180_000, sinceIsLowerBound: true } })
    )
    expect(screen.getByText('updated ≥ 3m ago')).toBeInTheDocument()
  })

  it('shows nothing extra without progress', () => {
    const { container } = renderWorking(card({ progress: null }))
    expect(screen.queryByText(/^updated /)).toBeNull()
    expect(container.querySelector('.card-progress')).toBeNull()
  })

  it('renders progress text as text, not HTML', () => {
    const { container } = renderWorking(
      card({ progress: { text: '<b>x</b>', since: now, sinceIsLowerBound: false } })
    )
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument()
    expect(container.querySelector('.card b')).toBeNull()
  })

  it('ticks the progress age with now', () => {
    const c = card({ progress: { text: 'Going.', since: now, sinceIsLowerBound: false } })
    const { board, rerender } = renderWorking(c)
    rerender(<Board board={board} now={now + 60_000} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('updated 1m ago')).toBeInTheDocument()
  })

  it.each([
    ['blocked', 'waiting'],
    ['error', 'waiting'],
    ['done', 'done'],
    ['idle', 'idle'],
    ['working', 'working'],
    ['unknown', 'working'],
  ] as const)('has no separate Reply label on a %s card', (status, column) => {
    const board = { ...empty, [column]: [card({ status })] }
    render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.queryByText('Reply')).toBeNull()
  })

  it('shows only the address when the terminal has no place in the window', () => {
    render(
      <Board
        board={{ ...empty, working: [card({ where: null })] }}
        now={now}
        stale={false}
        onOpen={() => {}}
      />
    )
    expect(screen.getByText('t7')).toHaveClass('card-place')
  })

  it('shows an error pill', () => {
    const board = { ...empty, waiting: [card({ status: 'error' })] }
    render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('error')).toHaveClass('pill', 'pill-error')
  })

  it('shows the last reply with its age', () => {
    const board = {
      ...empty,
      waiting: [
        card({
          status: 'blocked',
          lastReply: { summary: 'Answered "Yes"', at: now - 8_000, epoch: 0 },
        }),
      ],
    }
    render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('Answered "Yes" from Meerkat · 8s ago')).toHaveClass('card-last-reply')
  })

  it('renders the last reply as text, not HTML', () => {
    const board = {
      ...empty,
      waiting: [
        card({
          status: 'blocked',
          lastReply: { summary: 'Typed "<b>x</b>"', at: now, epoch: 0 },
        }),
      ],
    }
    const { container } = render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.getByText('Typed "<b>x</b>" from Meerkat · 0s ago')).toBeInTheDocument()
    expect(container.querySelector('.card b')).toBeNull()
  })

  it('shows no last reply line without one', () => {
    const board = { ...empty, waiting: [card({ status: 'blocked' })] }
    const { container } = render(<Board board={board} now={now} stale={false} onOpen={() => {}} />)
    expect(container.querySelector('.card-last-reply')).toBeNull()
  })

  it('calls onOpen on click and on Enter', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    render(
      <Board board={{ ...empty, working: [card()] }} now={now} stale={false} onOpen={onOpen} />
    )
    await user.click(screen.getByRole('button', { name: /refactor auth/ }))
    expect(onOpen).toHaveBeenLastCalledWith('t7')
    onOpen.mockClear()
    screen.getByRole('button', { name: /refactor auth/ }).focus()
    await user.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith('t7')
  })

  it('shows a loading skeleton with the four column headings instead of the empty message', () => {
    render(<Board board={null} now={now} stale={false} onOpen={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading sessions…')
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    ).toEqual(['Waiting for you', 'Done', 'Working', 'Idle'])
    expect(screen.queryByText(/No agent sessions yet/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows one message instead of four empty columns when there are no sessions', () => {
    render(<Board board={empty} now={now} stale={false} onOpen={() => {}} />)
    expect(
      screen.getByText('No agent sessions yet. One appears here when Herdr reports its status.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('shows Nothing here only in the empty columns of a board with sessions', () => {
    render(
      <Board board={{ ...empty, working: [card()] }} now={now} stale={false} onOpen={() => {}} />
    )
    expect(screen.getAllByText('Nothing here')).toHaveLength(3)
  })

  it('marks cards aria-disabled when stale', () => {
    render(
      <Board board={{ ...empty, working: [card()] }} now={now} stale={true} onOpen={() => {}} />
    )
    expect(screen.getByRole('button', { name: /refactor auth/ })).toHaveAttribute(
      'aria-disabled',
      'true'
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
