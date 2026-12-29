import { render, screen, within } from '@testing-library/react'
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

describe('SessionPane reply panel', () => {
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
