import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AgentStatus, Prompt, ReplyRequest } from '../shared/types'
import { ReplyPanel } from './ReplyPanel'
import type { ReplyResult } from './replyApi'

const FP = 'a'.repeat(64)

const permission: Prompt = {
  kind: 'permission',
  fingerprint: FP,
  tool: 'Bash command',
  request: 'npm test -- --run src/server\nRun the server unit tests',
  question: 'Do you want to proceed?',
  options: [
    { n: 1, label: 'Yes', description: null, approving: true },
    { n: 2, label: "Yes, and don't ask again for npm test", description: null, approving: true },
    {
      n: 3,
      label: 'No, and tell Claude what to do differently',
      description: null,
      approving: false,
    },
  ],
}

const choice: Prompt = {
  kind: 'choice',
  fingerprint: FP,
  header: 'Branch',
  question: 'Which branch should I use?',
  options: [
    { n: 1, label: 'main', description: 'The default branch', approving: false },
    { n: 2, label: 'feat/reply', description: null, approving: false },
    { n: 3, label: 'Type something.', description: null, approving: false },
  ],
  freeTextOption: 3,
}

const idle: Prompt = { kind: 'idle', fingerprint: FP }
const unrecognized: Prompt = { kind: 'unrecognized', fingerprint: FP }

type Send = (address: string, request: ReplyRequest) => Promise<ReplyResult>

interface Setup {
  prompt?: Prompt
  status?: AgentStatus
  disabled?: boolean
  send?: Send
}

function setup({ prompt = permission, status = 'blocked', disabled = false, send }: Setup = {}) {
  const sendMock = vi.fn<Send>(send ?? (() => Promise.resolve({ kind: 'sent' })))
  const onSent = vi.fn()
  const onPromptChanged = vi.fn()
  const view = render(
    <ReplyPanel
      address="t1"
      name="meerkat-audit"
      prompt={prompt}
      status={status}
      disabled={disabled}
      onSent={onSent}
      onPromptChanged={onPromptChanged}
      send={sendMock}
    />
  )
  const actions = () => sendMock.mock.calls.map(([, request]) => request.action)
  return { ...view, send: sendMock, onSent, onPromptChanged, actions, user: userEvent.setup() }
}

const NO = 'No, and tell Claude what to do differently'
const ALWAYS = "Yes, and don't ask again for npm test"

function sendButton(label: string): HTMLElement {
  return screen.getByRole('button', { name: `Send "${label}"` })
}

describe('ReplyPanel permission', () => {
  it('shows the tool, the question and a numbered answer list without repeating the request', () => {
    const { container } = setup()
    expect(screen.getByText('Permission: Bash command')).toBeInTheDocument()
    expect(container.querySelector('pre')).toBeNull()
    expect(screen.queryByText(/npm test -- --run src\/server/)).toBeNull()
    const answers = screen.getByRole('group', { name: 'Do you want to proceed?' })
    expect(
      within(answers)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.querySelector('.answer-number')?.textContent)
    ).toEqual(['1', '2', '3'])
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked()
    expect(screen.getByRole('radio', { name: ALWAYS })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: NO })).not.toBeChecked()
  })

  it('has one filled Send button that names the picked answer and says it confirms first', async () => {
    const { user, container } = setup()
    expect(sendButton('Yes')).toBeInTheDocument()
    expect(container.querySelectorAll('.reply-send')).toHaveLength(1)
    expect(screen.getByText('Asks you to confirm before it sends')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: NO }))
    expect(sendButton(NO)).toBeInTheDocument()
    expect(screen.queryByText('Asks you to confirm before it sends')).not.toBeInTheDocument()
  })

  it('asks for confirmation on an approving answer, focuses Cancel and sends nothing', async () => {
    const { user, send } = setup()
    await user.click(sendButton('Yes'))
    expect(
      screen.getByText(
        'Send "Yes" to meerkat-audit? It will run the request shown in the output above.'
      )
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(send).not.toHaveBeenCalled()
  })

  it('locks the answers while the confirm is open', async () => {
    const { user } = setup()
    await user.click(sendButton('Yes'))
    expect(screen.getByRole('radio', { name: NO })).toBeDisabled()
    expect(sendButton('Yes')).toBeDisabled()
  })

  it('Cancel closes the confirm without sending', async () => {
    const { user, send } = setup()
    await user.click(sendButton('Yes'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Send reply' })).not.toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })

  it('Send in the confirm sends the answer with the fingerprint and a fresh reply id', async () => {
    const { user, send, actions, onSent } = setup()
    await user.click(screen.getByRole('radio', { name: ALWAYS }))
    await user.click(sendButton(ALWAYS))
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([{ type: 'option', n: 2 }])
    const request = send.mock.calls[0]?.[1]
    expect(send.mock.calls[0]?.[0]).toBe('t1')
    expect(request?.fingerprint).toBe(FP)
    expect(request?.replyId).toMatch(/^[A-Za-z0-9-]{8,64}$/)
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Sent')).toBeInTheDocument()
  })

  it('announces Sent to screen readers without a visible notice', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('Sent')
    expect(status).toHaveClass('visually-hidden')
  })

  it('picks an answer with the arrow keys', async () => {
    const { user } = setup()
    screen.getByRole('radio', { name: 'Yes' }).focus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('radio', { name: NO })).toBeChecked()
    expect(sendButton(NO)).toBeInTheDocument()
  })

  it('sends a non-approving answer without confirm', async () => {
    const { user, actions } = setup()
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    expect(actions()).toEqual([{ type: 'option', n: 3 }])
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('uses a new reply id for every tap', async () => {
    const { user, send } = setup()
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    await user.click(sendButton(NO))
    const ids = send.mock.calls.map(([, request]) => request.replyId)
    expect(ids).toHaveLength(2)
    expect(ids[0]).not.toBe(ids[1])
  })

  it('disables the answers and Send while in flight so a double click sends once', async () => {
    let finish: (result: ReplyResult) => void = () => undefined
    const { user, send } = setup({
      send: () => new Promise<ReplyResult>((resolve) => (finish = resolve)),
    })
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.dblClick(sendButton(NO))
    expect(send).toHaveBeenCalledTimes(1)
    expect(sendButton(NO)).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeDisabled()
    finish({ kind: 'sent' })
    await screen.findByText('Sent')
    expect(sendButton(NO)).toBeEnabled()
  })

  it('swaps in the new prompt on prompt_changed and says so', async () => {
    const fresh: Prompt = { ...idle, fingerprint: 'b'.repeat(64) }
    const { user, onPromptChanged, onSent } = setup({
      send: () => Promise.resolve({ kind: 'prompt_changed', prompt: fresh }),
    })
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    expect(onPromptChanged).toHaveBeenCalledWith(fresh)
    expect(onSent).not.toHaveBeenCalled()
    expect(await screen.findByText('The prompt changed, here is the new one')).toBeInTheDocument()
  })

  it('shows an error message inline', async () => {
    const { user } = setup({
      send: () => Promise.resolve({ kind: 'error', message: 'Herdr is not reachable' }),
    })
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    expect(await screen.findByText('Herdr is not reachable')).toBeInTheDocument()
  })

  it('asks for a refetch after an unsure outcome and shows its message', async () => {
    const { user, onSent } = setup({
      send: () =>
        Promise.resolve({ kind: 'unsure', message: 'Could not reach Meerkat; check the output' }),
    })
    await user.click(screen.getByRole('radio', { name: NO }))
    await user.click(sendButton(NO))
    expect(await screen.findByText('Could not reach Meerkat; check the output')).toBeInTheDocument()
    expect(onSent).toHaveBeenCalledTimes(1)
  })

  it('drops an open confirm and the picked answer when the prompt changes underneath', async () => {
    const { user, rerender, onSent, onPromptChanged, send } = setup()
    await user.click(screen.getByRole('radio', { name: ALWAYS }))
    await user.click(sendButton(ALWAYS))
    rerender(
      <ReplyPanel
        address="t1"
        name="meerkat-audit"
        prompt={{ ...permission, fingerprint: 'c'.repeat(64) }}
        status="blocked"
        disabled={false}
        onSent={onSent}
        onPromptChanged={onPromptChanged}
        send={send}
      />
    )
    expect(screen.queryByRole('button', { name: 'Send reply' })).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked()
    expect(sendButton('Yes')).toBeEnabled()
  })
})

describe('ReplyPanel choice', () => {
  it('shows the header, the question, answers with descriptions and sends the picked one', async () => {
    const { user, actions } = setup({ prompt: choice })
    expect(screen.getByText('Branch')).toBeInTheDocument()
    const answers = screen.getByRole('group', { name: 'Which branch should I use?' })
    expect(within(answers).getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByRole('radio', { name: 'main' })).toHaveAccessibleDescription(
      'The default branch'
    )
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'feat/reply' }))
    await user.click(sendButton('feat/reply'))
    expect(actions()).toEqual([{ type: 'option', n: 2 }])
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('the free-text answer opens a text box whose Send replaces the answer Send', async () => {
    const { user, actions, container } = setup({ prompt: choice })
    await user.click(screen.getByRole('radio', { name: 'Type something.' }))
    expect(screen.queryByRole('button', { name: /^Send "/ })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.reply-send')).toHaveLength(1)
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), '  use develop  ')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([{ type: 'freeText', text: 'use develop' }])
  })

  it('refuses a line break in the free-text answer with an inline message', async () => {
    const { user, send } = setup({ prompt: choice })
    await user.click(screen.getByRole('radio', { name: 'Type something.' }))
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'one{Enter}two')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(screen.getByText("Line breaks can't be sent here")).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('ReplyPanel idle', () => {
  it('shows a text box whose Send sends a prompt with newlines', async () => {
    const { user, actions } = setup({ prompt: idle, status: 'idle' })
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'continue{Enter}please')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([{ type: 'prompt', text: 'continue\nplease' }])
  })

  it('labels the text box with visible text', () => {
    setup({ prompt: idle, status: 'idle' })
    const box = screen.getByRole('textbox', { name: 'Message' })
    expect(box).not.toHaveAttribute('aria-label')
    expect(screen.getByText('Message', { selector: 'label' })).toBeVisible()
  })

  it('⌘↩ sends', async () => {
    const { user, actions } = setup({ prompt: idle, status: 'done' })
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'continue')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(actions()).toEqual([{ type: 'prompt', text: 'continue' }])
  })

  it('clears the text box after a successful send', async () => {
    const { user } = setup({ prompt: idle, status: 'idle' })
    const box = screen.getByRole('textbox', { name: 'Message' })
    await user.type(box, 'continue')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    await screen.findByText('Sent')
    expect(box).toHaveValue('')
  })

  it.each(['!ls', '/compact', '  /clear'])('labels %s as Send as command', async (text) => {
    const { user, actions } = setup({ prompt: idle, status: 'idle' })
    await user.type(screen.getByRole('textbox', { name: 'Message' }), text)
    await user.click(screen.getByRole('button', { name: 'Send as command' }))
    expect(actions()).toEqual([{ type: 'prompt', text: text.trim() }])
  })

  it('refuses empty and over-long text without sending', async () => {
    const { user, send } = setup({ prompt: idle, status: 'idle' })
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(screen.getByText('Type something first')).toBeInTheDocument()
    const box = screen.getByRole('textbox', { name: 'Message' })
    await user.click(box)
    await user.paste('x'.repeat(4001))
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(screen.getByText('Keep it to 4000 characters or fewer')).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('ReplyPanel unrecognized', () => {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Enter', 'Esc']

  it('shows the hint, a keypad and a text box', () => {
    setup({ prompt: unrecognized, status: 'blocked' })
    expect(
      screen.getByText("Meerkat couldn't read this prompt; check the output first.")
    ).toBeInTheDocument()
    for (const key of keys) expect(screen.getByRole('button', { name: key })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Text to send' })).toBeInTheDocument()
  })

  it.each([
    ['3', '3'],
    ['Enter', 'enter'],
  ])('blocked: %s goes through the confirm panel', async (label, key) => {
    const { user, actions } = setup({ prompt: unrecognized, status: 'blocked' })
    await user.click(screen.getByRole('button', { name: label }))
    expect(actions()).toEqual([])
    expect(
      screen.getByText(
        `Send "${label}" to meerkat-audit? This screen may be asking for permission; check the output above.`
      )
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(screen.getByRole('textbox', { name: 'Text to send' })).toBeDisabled()
    const panel = screen.getByRole('group', { name: 'Confirm reply' })
    await user.click(within(panel).getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([{ type: 'keys', keys: [key] }])
  })

  it('blocked: Esc sends at once', async () => {
    const { user, actions } = setup({ prompt: unrecognized, status: 'blocked' })
    await user.click(screen.getByRole('button', { name: 'Esc' }))
    expect(actions()).toEqual([{ type: 'keys', keys: ['esc'] }])
  })

  it('blocked: typed text goes through the confirm panel, then sends with Enter', async () => {
    const { user, actions } = setup({ prompt: unrecognized, status: 'blocked' })
    await user.type(screen.getByRole('textbox', { name: 'Text to send' }), 'yes please')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([])
    expect(
      screen.getByText(
        'Send "yes please" and press Enter in meerkat-audit? This screen may be asking for permission; check the output above.'
      )
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    const panel = screen.getByRole('group', { name: 'Confirm reply' })
    await user.click(within(panel).getByRole('button', { name: 'Send reply' }))
    expect(actions()).toEqual([{ type: 'text', text: 'yes please' }])
  })

  it('error status: offers the keypad and text box like a blocked screen', () => {
    setup({ prompt: unrecognized, status: 'error' })
    expect(screen.getByRole('button', { name: 'Enter' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Text to send' })).toBeInTheDocument()
  })

  it('unknown status: digits still go through the confirm panel', async () => {
    const { user, actions } = setup({ prompt: unrecognized, status: 'unknown' })
    await user.click(screen.getByRole('button', { name: '1' }))
    expect(actions()).toEqual([])
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it.each<AgentStatus>(['idle', 'done'])(
    '%s (draft in the box): only Esc, no text box, no Enter, no digits',
    (status) => {
      setup({ prompt: unrecognized, status })
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Enter' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '1' })).not.toBeInTheDocument()
      expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Esc'])
    }
  )

  it.each<AgentStatus>(['idle', 'done'])(
    '%s (draft in the box): Esc goes through the confirm panel',
    async (status) => {
      const { user, actions } = setup({ prompt: unrecognized, status })
      await user.click(screen.getByRole('button', { name: 'Esc' }))
      expect(actions()).toEqual([])
      expect(
        screen.getByText(
          'Send "Esc" to meerkat-audit? If this session is still running, Esc interrupts it; check the output above.'
        )
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
      const panel = screen.getByRole('group', { name: 'Confirm reply' })
      await user.click(within(panel).getByRole('button', { name: 'Send reply' }))
      expect(actions()).toEqual([{ type: 'keys', keys: ['esc'] }])
    }
  )

  it('idle (draft in the box): cancelling the Esc confirm sends nothing', async () => {
    const { user, actions } = setup({ prompt: unrecognized, status: 'idle' })
    await user.click(screen.getByRole('button', { name: 'Esc' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: 'Confirm reply' })).not.toBeInTheDocument()
    expect(actions()).toEqual([])
  })
})

describe('ReplyPanel visibility and state', () => {
  it('renders nothing while working', () => {
    const { container } = setup({ prompt: permission, status: 'working' })
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing for prompt none', () => {
    const { container } = setup({ prompt: { kind: 'none' }, status: 'blocked' })
    expect(container).toBeEmptyDOMElement()
  })

  it.each<Prompt>([permission, choice, idle, unrecognized])(
    'disables every control when Herdr is disconnected (%#)',
    (prompt) => {
      setup({ prompt, status: prompt.kind === 'idle' ? 'idle' : 'blocked', disabled: true })
      for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
      for (const box of screen.queryAllByRole('textbox')) expect(box).toBeDisabled()
    }
  )

  it('renders labels as text, not markup', () => {
    const markup: Prompt = {
      kind: 'permission',
      fingerprint: FP,
      tool: '<i>Bash</i>',
      request: '<script>x()</script><b>rm</b>',
      question: '<u>Proceed?</u>',
      options: [{ n: 1, label: '<em>Yes</em>', description: null, approving: true }],
    }
    const { container } = setup({ prompt: markup })
    expect(container.querySelector('script, b, i, u, em')).toBeNull()
    expect(screen.getByText('Permission: <i>Bash</i>')).toBeInTheDocument()
    expect(screen.getByText('<u>Proceed?</u>')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '<em>Yes</em>' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send "<em>Yes</em>"' })).toBeInTheDocument()
  })
})
