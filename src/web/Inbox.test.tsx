import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { BoardView } from '../shared/types'
import { Inbox } from './Inbox'
import { card, ok } from './sessionPaneTestData'

const board: BoardView = {
  waiting: [card({ address: 't1', name: 'first', status: 'blocked' })],
  done: [],
  working: [card({ address: 't2', name: 'second' })],
  idle: [],
}

const empty: BoardView = { waiting: [], done: [], working: [], idle: [] }

interface Options {
  board?: BoardView | null
  selected?: string | null
  narrow?: boolean
}

function renderInbox({ board: shown = board, selected = null, narrow = false }: Options = {}) {
  const onSelect = vi.fn()
  const onAutoSelect = vi.fn()
  const onBack = vi.fn()
  const fetchOutput = vi.fn().mockResolvedValue(ok('output text'))
  const props = {
    board: shown,
    now: 0,
    stale: false,
    herdrConnected: true,
    onSelect,
    onAutoSelect,
    onBack,
    isNarrow: () => narrow,
    fetchOutput,
  }
  const view = render(<Inbox {...props} selected={selected} />)
  const reselect = (next: string | null) => view.rerender(<Inbox {...props} selected={next} />)
  return { onSelect, onAutoSelect, onBack, fetchOutput, reselect, ...view }
}

function inbox(container: HTMLElement): Element {
  const element = container.querySelector('.inbox')
  if (element === null) throw new Error('inbox not rendered')
  return element
}

describe('Inbox auto-select', () => {
  it('opens the oldest waiting session on a wide screen when nothing is selected', () => {
    const { onAutoSelect, onSelect } = renderInbox()
    expect(onAutoSelect).toHaveBeenCalledWith('t1')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('leaves the list in view on a phone', () => {
    const { onAutoSelect } = renderInbox({ narrow: true })
    expect(onAutoSelect).not.toHaveBeenCalled()
  })

  it('keeps an existing selection and waits for the board', () => {
    expect(renderInbox({ selected: 't2' }).onAutoSelect).not.toHaveBeenCalled()
  })

  it('does nothing while loading or when nothing waits', () => {
    expect(renderInbox({ board: null }).onAutoSelect).not.toHaveBeenCalled()
  })
})

describe('Inbox', () => {
  it('selects a session when its row is clicked', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderInbox()
    await user.click(screen.getByRole('button', { name: /second/ }))
    expect(onSelect).toHaveBeenCalledWith('t2')
  })

  it('opens the selected session in the pane and marks its row', async () => {
    renderInbox({ selected: 't2' })
    expect(screen.getByRole('region', { name: 'Session second' })).toBeInTheDocument()
    expect(await screen.findByText('output text')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /second/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /first/ })).not.toHaveAttribute('aria-current')
  })

  it('asks for a selection when sessions exist but none is selected', () => {
    const { container } = renderInbox()
    expect(screen.getByText('Select a session to read its output and reply.')).toBeInTheDocument()
    expect(inbox(container)).toHaveAttribute('data-view', 'list')
  })

  it('shows no pane text while loading or when there are no sessions', () => {
    const { reselect } = renderInbox({ board: null, selected: 't2' })
    expect(screen.queryByText(/Select a session/)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /^Session / })).not.toBeInTheDocument()
    reselect(null)
    expect(screen.queryByText(/Select a session/)).not.toBeInTheDocument()
  })

  it('shows the list while loading even with a selection in the URL', () => {
    const { container } = renderInbox({ board: null, selected: 't2' })
    expect(inbox(container)).toHaveAttribute('data-view', 'list')
  })

  it('gives the whole width to the empty message when there are no sessions', () => {
    const { container, rerender } = renderInbox({ board: empty })
    expect(screen.queryByText(/Select a session/)).not.toBeInTheDocument()
    expect(inbox(container)).toHaveAttribute('data-empty', 'true')
    rerender(
      <Inbox
        board={board}
        now={0}
        stale={false}
        herdrConnected
        selected={null}
        onSelect={vi.fn()}
        onAutoSelect={vi.fn()}
        onBack={vi.fn()}
        isNarrow={() => false}
      />
    )
    expect(inbox(container)).not.toHaveAttribute('data-empty')
  })

  it('keeps the selected pane, its closed state and the way back when the board empties', async () => {
    const { container, rerender, fetchOutput } = renderInbox({ selected: 't1', narrow: true })
    await screen.findByText('output text')
    rerender(
      <Inbox
        board={empty}
        now={0}
        stale={false}
        herdrConnected
        selected="t1"
        onSelect={vi.fn()}
        onAutoSelect={vi.fn()}
        onBack={vi.fn()}
        isNarrow={() => true}
        fetchOutput={fetchOutput}
      />
    )
    expect(inbox(container)).not.toHaveAttribute('data-empty')
    expect(inbox(container)).toHaveAttribute('data-view', 'detail')
    const pane = screen.getByRole('region', { name: 'Session first' })
    expect(within(pane).getByText('Session closed')).toBeInTheDocument()
    expect(within(pane).getByText('output text')).toBeInTheDocument()
    expect(within(pane).getByRole('link', { name: 'All sessions' })).toBeInTheDocument()
  })

  it('keeps the pane and its way back for a link to a session when there are no sessions', () => {
    const { container } = renderInbox({ board: empty, selected: 't9', narrow: true })
    expect(inbox(container)).not.toHaveAttribute('data-empty')
    expect(screen.getByRole('link', { name: 'All sessions' })).toBeInTheDocument()
  })

  it('switches to the detail view when a session is selected', () => {
    const { container } = renderInbox({ selected: 't2' })
    expect(inbox(container)).toHaveAttribute('data-view', 'detail')
  })

  it('keeps the pane on its session when the card moves to another group', async () => {
    const { rerender, fetchOutput } = renderInbox({ selected: 't1' })
    await screen.findByText('output text')
    const moved: BoardView = {
      ...board,
      waiting: [],
      done: [card({ address: 't1', name: 'first', status: 'done', statusEpoch: 1 })],
    }
    rerender(
      <Inbox
        board={moved}
        now={0}
        stale={false}
        herdrConnected
        selected="t1"
        onSelect={vi.fn()}
        onAutoSelect={vi.fn()}
        onBack={vi.fn()}
        isNarrow={() => false}
        fetchOutput={fetchOutput}
      />
    )
    expect(screen.getByRole('region', { name: 'Session first' })).toBeInTheDocument()
    expect(screen.queryByText('Session closed')).not.toBeInTheDocument()
  })

  it('moves focus to the selected row on Escape beside the list', async () => {
    const user = userEvent.setup()
    const { onBack } = renderInbox({ selected: 't2' })
    await screen.findByText('output text')
    screen.getByRole('button', { name: 'Refresh' }).focus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: /second/ })).toHaveFocus()
    expect(onBack).not.toHaveBeenCalled()
  })

  it('goes back to the list on Escape on a narrow screen and focuses the row', async () => {
    const user = userEvent.setup()
    const { onBack, reselect } = renderInbox({ selected: 't2', narrow: true })
    await screen.findByText('output text')
    await user.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(1)
    reselect(null)
    await waitFor(() => expect(screen.getByRole('button', { name: /second/ })).toHaveFocus())
  })

  it('focuses the row again after All sessions', async () => {
    const user = userEvent.setup()
    const { onBack, reselect } = renderInbox({ selected: 't2', narrow: true })
    await screen.findByText('output text')
    await user.click(screen.getByRole('link', { name: 'All sessions' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    reselect(null)
    await waitFor(() => expect(screen.getByRole('button', { name: /second/ })).toHaveFocus())
  })

  it('does nothing on Escape with no selection', async () => {
    const user = userEvent.setup()
    const { onBack } = renderInbox()
    await user.keyboard('{Escape}')
    expect(onBack).not.toHaveBeenCalled()
  })

  it('moves focus into the pane when a row opens it on a narrow screen', async () => {
    const user = userEvent.setup()
    const { onSelect, reselect } = renderInbox({ narrow: true })
    await user.click(screen.getByRole('button', { name: /second/ }))
    expect(onSelect).toHaveBeenCalledWith('t2')
    reselect('t2')
    expect(screen.getByRole('heading', { level: 2, name: 'second' })).toHaveFocus()
  })

  it('leaves focus on the row when it opens the pane beside the list', async () => {
    const user = userEvent.setup()
    const { reselect } = renderInbox()
    await user.click(screen.getByRole('button', { name: /second/ }))
    reselect('t2')
    expect(screen.getByRole('button', { name: /second/ })).toHaveFocus()
  })
})
