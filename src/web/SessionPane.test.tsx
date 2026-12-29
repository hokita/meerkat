import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Card, Prompt, ReplyRequest } from '../shared/types'
import { SessionPane } from './SessionPane'
import { card, json, ok } from './sessionPaneTestData'
import type { ReplyResult } from './replyApi'

const permission: Prompt = {
  kind: 'permission',
  fingerprint: 'a'.repeat(64),
  tool: 'Bash command',
  request: 'npm test',
  question: 'Do you want to proceed?',
  options: [
    { n: 1, label: 'Yes', description: null, approving: true },
    { n: 2, label: 'No', description: null, approving: false },
  ],
}

const unrecognized: Prompt = { kind: 'unrecognized', fingerprint: 'b'.repeat(64) }

type Send = (address: string, request: ReplyRequest) => Promise<ReplyResult>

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

  describe('reply panel', () => {
    function pane(
      fetchOutput: (address: string) => Promise<Response>,
      send: Send,
      overrides: Partial<Card> = { status: 'blocked' },
      herdrConnected = true
    ) {
      return (
        <SessionPane
          address="p1"
          card={card(overrides)}
          onBack={vi.fn()}
          fetchOutput={fetchOutput}
          herdrConnected={herdrConnected}
          send={send}
        />
      )
    }

    it('shows a permission panel below the output that holds its request', async () => {
      const send = vi.fn<Send>()
      render(pane(vi.fn().mockResolvedValue(ok('screen', false, permission)), send))
      const panel = await screen.findByRole('region', { name: 'Reply' })
      const output = screen.getByText('screen')
      expect(panel.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
      expect(within(panel).getByText('Permission: Bash command')).toBeInTheDocument()
    })

    it('shows an unrecognized panel below the output it refers to', async () => {
      render(pane(vi.fn().mockResolvedValue(ok('screen', false, unrecognized)), vi.fn<Send>()))
      const panel = await screen.findByRole('region', { name: 'Reply' })
      const output = screen.getByText('screen')
      expect(panel.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    })

    it('shows no panel while the card is working', async () => {
      render(
        pane(vi.fn().mockResolvedValue(ok('screen', false, permission)), vi.fn<Send>(), {
          status: 'working',
        })
      )
      await screen.findByText('screen')
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('shows no panel when the output response has no prompt', async () => {
      render(
        pane(vi.fn().mockResolvedValue(json({ text: 'screen', truncated: false })), vi.fn<Send>())
      )
      await screen.findByText('screen')
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('disables the controls when Herdr is disconnected', async () => {
      render(
        pane(
          vi.fn().mockResolvedValue(ok('screen', false, permission)),
          vi.fn<Send>(),
          { status: 'blocked' },
          false
        )
      )
      const panel = await screen.findByRole('region', { name: 'Reply' })
      for (const button of within(panel).getAllByRole('button')) expect(button).toBeDisabled()
      for (const radio of within(panel).getAllByRole('radio')) expect(radio).toBeDisabled()
    })

    it('refetches the output once after a successful send', async () => {
      const user = userEvent.setup()
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, permission))
        .mockResolvedValueOnce(ok('after'))
      const send = vi.fn<Send>().mockResolvedValue({ kind: 'sent' })
      render(pane(fetchOutput, send))
      await screen.findByText('before')
      await user.click(screen.getByRole('radio', { name: 'No' }))
      await user.click(screen.getByRole('button', { name: 'Send "No"' }))
      expect(await screen.findByText('after')).toBeInTheDocument()
      expect(fetchOutput).toHaveBeenCalledTimes(2)
      expect(send.mock.calls[0]?.[1].action).toEqual({ type: 'option', n: 2 })
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('swaps in the new prompt on prompt_changed and refreshes the output it belongs to', async () => {
      const user = userEvent.setup()
      const fresh: Prompt = { ...permission, fingerprint: 'c'.repeat(64), request: 'npm run lint' }
      let finishRefresh: (response: Response) => void = () => undefined
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, permission))
        .mockReturnValueOnce(new Promise<Response>((resolve) => (finishRefresh = resolve)))
      const send = vi.fn<Send>().mockResolvedValue({ kind: 'prompt_changed', prompt: fresh })
      render(pane(fetchOutput, send))
      await screen.findByText('before')
      await user.click(screen.getByRole('radio', { name: 'No' }))
      await user.click(screen.getByRole('button', { name: 'Send "No"' }))
      expect(await screen.findByText('The prompt changed, here is the new one')).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'No' })).toBeDisabled()
      finishRefresh(ok('after', false, fresh))
      await screen.findByText('after')
      expect(screen.getByRole('radio', { name: 'No' })).toBeEnabled()
      expect(screen.getByText('The prompt changed, here is the new one')).toBeInTheDocument()
    })

    it('keeps the panel notice when the prompt changes kind', async () => {
      const user = userEvent.setup()
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, unrecognized))
        .mockResolvedValueOnce(ok('after', false, permission))
      const send = vi.fn<Send>().mockResolvedValue({ kind: 'prompt_changed', prompt: permission })
      render(pane(fetchOutput, send))
      await screen.findByText('before')
      await user.click(screen.getByRole('button', { name: 'Esc' }))
      await screen.findByText('after')
      const panel = screen.getByRole('region', { name: 'Reply' })
      expect(within(panel).getByText('Permission: Bash command')).toBeInTheDocument()
      expect(within(panel).getByText('The prompt changed, here is the new one')).toBeInTheDocument()
    })

    it('refetches when the status epoch changes and never offers the old prompt meanwhile', async () => {
      const second: Prompt = {
        ...permission,
        fingerprint: 'd'.repeat(64),
        request: 'rm -rf build',
        options: [{ n: 1, label: 'Allow B', description: null, approving: true }],
      }
      let finishRefetch: (response: Response) => void = () => undefined
      const refetch = new Promise<Response>((resolve) => (finishRefetch = resolve))
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('screen A', false, permission))
        .mockImplementation(() => refetch.then((response) => response.clone()))
      const send = vi.fn<Send>()
      const { rerender } = render(pane(fetchOutput, send, { status: 'blocked', statusEpoch: 1 }))
      await screen.findByText('Permission: Bash command')
      rerender(pane(fetchOutput, send, { status: 'working', statusEpoch: 2 }))
      rerender(pane(fetchOutput, send, { status: 'blocked', statusEpoch: 3 }))
      const stale = screen.getByRole('region', { name: 'Reply' })
      const buttons = within(stale).getAllByRole('button')
      expect(buttons.map((button) => button.textContent)).toContain('Send "Yes"')
      expect(within(stale).getByRole('radio', { name: 'Yes' })).toBeDisabled()
      for (const button of buttons) expect(button).toBeDisabled()
      finishRefetch(ok('screen B', false, second))
      expect(await screen.findByText('screen B')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Send "Allow B"' })).toBeEnabled()
      expect(fetchOutput.mock.calls.length).toBeGreaterThanOrEqual(2)
      expect(send).not.toHaveBeenCalled()
    })

    it('keeps a draft across an epoch change and locks it until the refetch lands', async () => {
      const user = userEvent.setup()
      const idle: Prompt = { kind: 'idle', fingerprint: 'e'.repeat(64) }
      const later: Prompt = { kind: 'idle', fingerprint: 'f'.repeat(64) }
      let finishRefetch: (response: Response) => void = () => undefined
      const refetch = new Promise<Response>((resolve) => (finishRefetch = resolve))
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('screen A', false, idle))
        .mockImplementation(() => refetch.then((response) => response.clone()))
      const send = vi.fn<Send>()
      const { rerender } = render(pane(fetchOutput, send, { status: 'idle', statusEpoch: 1 }))
      await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'half done')
      rerender(pane(fetchOutput, send, { status: 'idle', statusEpoch: 2 }))
      const box = screen.getByRole('textbox', { name: 'Message' })
      expect(box).toHaveValue('half done')
      expect(box).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled()
      finishRefetch(ok('screen B', false, later))
      await screen.findByText('screen B')
      expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('half done')
      expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled()
      expect(send).not.toHaveBeenCalled()
    })

    it('keeps the prompt changed notice when the epoch changes at the same time', async () => {
      const user = userEvent.setup()
      const fresh: Prompt = { ...permission, fingerprint: 'c'.repeat(64), request: 'npm run lint' }
      let answer: (result: ReplyResult) => void = () => undefined
      const send = vi.fn<Send>(() => new Promise<ReplyResult>((resolve) => (answer = resolve)))
      let finishRefetch: (response: Response) => void = () => undefined
      const refetch = new Promise<Response>((resolve) => (finishRefetch = resolve))
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, permission))
        .mockImplementation(() => refetch.then((response) => response.clone()))
      const { rerender } = render(pane(fetchOutput, send, { status: 'blocked', statusEpoch: 1 }))
      await screen.findByText('before')
      await user.click(screen.getByRole('radio', { name: 'No' }))
      await user.click(screen.getByRole('button', { name: 'Send "No"' }))
      rerender(pane(fetchOutput, send, { status: 'blocked', statusEpoch: 2 }))
      answer({ kind: 'prompt_changed', prompt: fresh })
      expect(await screen.findByText('The prompt changed, here is the new one')).toBeInTheDocument()
      finishRefetch(ok('after', false, fresh))
      await screen.findByText('after')
      expect(screen.getByText('The prompt changed, here is the new one')).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'No' })).toBeEnabled()
    })

    it('refetches the output after an unsure outcome', async () => {
      const user = userEvent.setup()
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, permission))
        .mockResolvedValueOnce(ok('after'))
      const send = vi
        .fn<Send>()
        .mockResolvedValue({ kind: 'unsure', message: 'Could not reach Meerkat' })
      render(pane(fetchOutput, send))
      await screen.findByText('before')
      await user.click(screen.getByRole('radio', { name: 'No' }))
      await user.click(screen.getByRole('button', { name: 'Send "No"' }))
      expect(await screen.findByText('after')).toBeInTheDocument()
      expect(fetchOutput).toHaveBeenCalledTimes(2)
    })

    it('shows no panel for a malformed prompt but still shows the output', async () => {
      const malformed = { kind: 'permission', fingerprint: 'a'.repeat(64), tool: 'Bash' }
      render(
        pane(
          vi.fn().mockResolvedValue(json({ text: 'screen', truncated: false, prompt: malformed })),
          vi.fn<Send>()
        )
      )
      expect(await screen.findByText('screen')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('hides the panel when a refresh fails, so stale output is never answered', async () => {
      const user = userEvent.setup()
      const fetchOutput = vi
        .fn()
        .mockResolvedValueOnce(ok('before', false, unrecognized))
        .mockResolvedValueOnce(json({ error: 'herdr_disconnected' }, 503))
      render(pane(fetchOutput, vi.fn<Send>()))
      await screen.findByRole('region', { name: 'Reply' })
      await user.click(screen.getByRole('button', { name: 'Refresh' }))
      await screen.findByText('Herdr is not reachable')
      expect(screen.getByText('before')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('shows no panel once the session closed', async () => {
      const fetchOutput = vi.fn().mockResolvedValue(ok('screen', false, permission))
      const send = vi.fn<Send>()
      const { rerender } = render(pane(fetchOutput, send))
      await screen.findByRole('region', { name: 'Reply' })
      rerender(
        <SessionPane
          address="p1"
          card={null}
          onBack={vi.fn()}
          fetchOutput={fetchOutput}
          herdrConnected
          send={send}
        />
      )
      expect(screen.queryByRole('region', { name: 'Reply' })).not.toBeInTheDocument()
    })

    it('keeps the output a text child when a prompt is shown', async () => {
      const text = '<b>bold</b>'
      const { container } = render(
        pane(vi.fn().mockResolvedValue(ok(text, false, unrecognized)), vi.fn<Send>())
      )
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(container.querySelector('b')).toBeNull()
    })
  })
})
