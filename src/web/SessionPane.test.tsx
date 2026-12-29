import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionPane } from './SessionPane'
import { card, json, ok } from './sessionPaneTestData'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SessionPane', () => {
  it('shows Loading… and then the text in a pre', async () => {
    const fetchOutput = vi.fn().mockResolvedValue(ok('line one\nline two'))
    render(<SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    const pre = await screen.findByText(/line one/)
    expect(pre.tagName).toBe('PRE')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(fetchOutput).toHaveBeenCalledWith('p1')
  })

  it('is a labelled region, not a modal dialog, headed by the card name', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    expect(screen.getByRole('region', { name: 'Session refactor auth' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'refactor auth' })).toBeInTheDocument()
    expect(screen.getByText('acme/api')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await screen.findByText('x')
  })

  it('shows where the session runs and its progress in the header', async () => {
    render(
      <SessionPane
        address="p1"
        card={card({
          progress: { text: 'Parser tests pass.', since: Date.now(), sinceIsLowerBound: false },
        })}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    const header = screen.getByRole('region', { name: 'Session refactor auth' })
    expect(within(header).getByText('p1 · api / 2')).toBeInTheDocument()
    expect(within(header).getByText('Parser tests pass.')).toBeInTheDocument()
    await screen.findByText('x')
  })

  it('uses (unnamed) for a card without a name', async () => {
    render(
      <SessionPane
        address="p1"
        card={card({ name: null })}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    expect(screen.getByRole('region', { name: 'Session (unnamed)' })).toBeInTheDocument()
    await screen.findByText('x')
  })

  it('leaves focus where it was when it opens beside the list', async () => {
    render(
      <>
        <button type="button">Row</button>
        <SessionPane
          address="p1"
          card={card()}
          onBack={vi.fn()}
          fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
        />
      </>
    )
    const row = screen.getByRole('button', { name: 'Row' })
    row.focus()
    await screen.findByText('x')
    expect(row).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  })

  it('moves focus to its heading when it opens as a page of its own', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        takeFocus
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    expect(screen.getByRole('heading', { level: 2, name: 'refactor auth' })).toHaveFocus()
    await screen.findByText('x')
  })

  it('shows the truncation note only when truncated', async () => {
    const { rerender } = render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('a', true))}
      />
    )
    expect(await screen.findByText('Earlier output is not shown')).toBeInTheDocument()
    rerender(
      <SessionPane
        address="p2"
        card={card({ address: 'p2' })}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('b', false))}
      />
    )
    await screen.findByText('b')
    expect(screen.queryByText('Earlier output is not shown')).not.toBeInTheDocument()
  })

  it('Refresh fetches again', async () => {
    const user = userEvent.setup()
    const fetchOutput = vi
      .fn()
      .mockResolvedValueOnce(ok('first'))
      .mockResolvedValueOnce(ok('second'))
    render(<SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />)
    await screen.findByText('first')
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('second')).toBeInTheDocument()
    expect(fetchOutput).toHaveBeenCalledTimes(2)
  })

  it('All sessions calls onBack', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={onBack}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    await screen.findByText('x')
    await user.click(screen.getByRole('link', { name: 'All sessions' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('collapses runs of blank terminal lines in the output', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('top\n\n\n\n\n\nbottom'))}
      />
    )
    expect((await screen.findByText(/top/)).textContent).toBe('top\n\nbottom')
  })

  it('heads an unknown address with the address and offers no Refresh', () => {
    render(<SessionPane address="t99" card={null} onBack={vi.fn()} fetchOutput={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 't99' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
  })

  it('switches to the session name when the address appears', async () => {
    const fetchOutput = vi.fn().mockResolvedValue(ok('x'))
    const view = render(
      <SessionPane address="t12" card={null} onBack={vi.fn()} fetchOutput={fetchOutput} />
    )
    view.rerender(
      <SessionPane
        address="t12"
        card={card({ address: 't12', name: 'late-one' })}
        onBack={vi.fn()}
        fetchOutput={fetchOutput}
      />
    )
    expect(screen.getByRole('heading', { name: 'late-one' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
    await screen.findByText('x')
  })

  it('says the session is not in Herdr and fetches nothing for an address it never saw', () => {
    const fetchOutput = vi.fn().mockResolvedValue(ok('x'))
    render(<SessionPane address="zz" card={null} onBack={vi.fn()} fetchOutput={fetchOutput} />)
    expect(
      screen.getByText('Herdr has no session at this address. Pick one from the list.')
    ).toBeInTheDocument()
    expect(fetchOutput).not.toHaveBeenCalled()
  })

  it('renders markup in the output literally', async () => {
    const text = '<b>bold</b><script>x()</script>'
    const { container } = render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok(text))}
      />
    )
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(container.querySelector('pre b')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
  })

  it('shows Session closed, keeps the text and disables Refresh when the card goes null', async () => {
    const fetchOutput = vi.fn().mockResolvedValue(ok('last words'))
    const { rerender } = render(
      <SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />
    )
    await screen.findByText('last words')
    rerender(<SessionPane address="p1" card={null} onBack={vi.fn()} fetchOutput={fetchOutput} />)
    expect(screen.getByText('Session closed')).toBeInTheDocument()
    expect(screen.getByText('last words')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled()
    expect(screen.getByRole('region', { name: 'Session refactor auth' })).toBeInTheDocument()
    expect(fetchOutput).toHaveBeenCalledTimes(1)
  })

  it('shows Session closed for a 404', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(json({ error: 'session_closed' }, 404))}
      />
    )
    expect(await screen.findByText('Session closed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled()
  })

  it('shows Herdr is not reachable for a 503', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(json({ error: 'herdr_disconnected' }, 503))}
      />
    )
    expect(await screen.findByText('Herdr is not reachable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('shows a retry hint for a network error', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockRejectedValue(new TypeError('network'))}
      />
    )
    expect(
      await screen.findByText('Could not load output. Refresh to try again.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('shows the load error for a malformed output body', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(json({ text: 1 }))}
      />
    )
    expect(
      await screen.findByText('Could not load output. Refresh to try again.')
    ).toBeInTheDocument()
  })

  it('shows a retry hint for a 502', async () => {
    render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(json({ error: 'herdr_error' }, 502))}
      />
    )
    expect(
      await screen.findByText('Could not load output. Refresh to try again.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('renders large output in a scroll container scrolled to the bottom', async () => {
    const setScrollTop = vi.fn()
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(5000)
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set: setScrollTop,
    })
    const text = 'x'.repeat(64 * 1024)
    const { container } = render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok(text))}
      />
    )
    await waitFor(() => expect(container.querySelector('pre')).not.toBeNull())
    expect(container.querySelector('.pane-scroll pre')).not.toBeNull()
    expect(setScrollTop).toHaveBeenLastCalledWith(5000)
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop')
  })

  it('ignores a response that arrives after the pane changed', async () => {
    let resolveFirst: (response: Response) => void = () => undefined
    const fetchOutput = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(ok('pane two'))
    const { rerender } = render(
      <SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />
    )
    rerender(
      <SessionPane
        address="p2"
        card={card({ address: 'p2' })}
        onBack={vi.fn()}
        fetchOutput={fetchOutput}
      />
    )
    await screen.findByText('pane two')
    resolveFirst(ok('pane one'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText('pane one')).not.toBeInTheDocument()
    expect(screen.getByText('pane two')).toBeInTheDocument()
  })

  it('does not show the previous pane text while the next pane loads', async () => {
    const fetchOutput = vi
      .fn()
      .mockResolvedValueOnce(ok('pane one'))
      .mockReturnValueOnce(new Promise<Response>(() => undefined))
    const { rerender } = render(
      <SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />
    )
    await screen.findByText('pane one')
    rerender(
      <SessionPane
        address="p2"
        card={card({ address: 'p2' })}
        onBack={vi.fn()}
        fetchOutput={fetchOutput}
      />
    )
    expect(screen.queryByText('pane one')).not.toBeInTheDocument()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('does not update state after unmount', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let resolve: (response: Response) => void = () => undefined
    const fetchOutput = vi.fn().mockReturnValue(new Promise<Response>((r) => (resolve = r)))
    const { unmount } = render(
      <SessionPane address="p1" card={card()} onBack={vi.fn()} fetchOutput={fetchOutput} />
    )
    unmount()
    resolve(ok('late'))
    await new Promise((r) => setTimeout(r, 0))
    expect(errors).not.toHaveBeenCalled()
  })
})
