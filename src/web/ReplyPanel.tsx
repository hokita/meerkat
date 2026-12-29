import { useState } from 'react'
import type {
  AgentStatus,
  Prompt,
  PromptOption,
  ReplyAction,
  ReplyKey,
  ReplyRequest,
} from '../shared/types'
import { sendReply, type ReplyResult } from './replyApi'
import {
  AnswerList,
  ConfirmPanel,
  KEY_LABELS,
  Keypad,
  SendAnswer,
  TextReply,
} from './ReplyControls'

interface ReplyPanelProps {
  address: string
  name: string
  prompt: Prompt
  status: AgentStatus
  disabled: boolean
  onSent: () => void
  onPromptChanged: (prompt: Prompt) => void
  send?: (address: string, request: ReplyRequest) => Promise<ReplyResult>
}

type Waiting = Exclude<Prompt, { kind: 'none' }>

interface Pending {
  fingerprint: string
  message: string
  action: ReplyAction
}

interface Draft {
  kind: string
  text: string
}

interface Pick {
  fingerprint: string
  n: number
}

interface Answerable {
  title: string | null
  question: string
  options: PromptOption[]
}

function answerableFor(prompt: Waiting): Answerable | null {
  if (prompt.kind === 'permission') {
    return {
      title: `Permission: ${prompt.tool}`,
      question: prompt.question,
      options: prompt.options,
    }
  }
  if (prompt.kind === 'choice') {
    return { title: prompt.header, question: prompt.question, options: prompt.options }
  }
  return null
}

interface TextBox {
  label: string
  newlines: boolean
  commands: boolean
  confirmFirst: boolean
  action: (text: string) => ReplyAction
}

const ESC_ONLY: readonly ReplyKey[] = ['esc']
const UNREAD_HINT = "Meerkat couldn't read this prompt; check the output first."
const CHANGED = 'The prompt changed, here is the new one'

function textBoxFor(prompt: Waiting, status: AgentStatus, freeTextOpen: boolean): TextBox | null {
  switch (prompt.kind) {
    case 'choice':
      if (!freeTextOpen) return null
      return {
        label: 'Your answer',
        newlines: false,
        commands: false,
        confirmFirst: false,
        action: (text) => ({ type: 'freeText', text }),
      }
    case 'idle':
      return {
        label: 'Message',
        newlines: true,
        commands: true,
        confirmFirst: false,
        action: (text) => ({ type: 'prompt', text }),
      }
    case 'unrecognized':
      if (isDraftScreen(status)) return null
      return {
        label: 'Text to send',
        newlines: false,
        commands: true,
        confirmFirst: true,
        action: (text) => ({ type: 'text', text }),
      }
    case 'permission':
      return null
  }
}

function isDraftScreen(status: AgentStatus): boolean {
  return status === 'idle' || status === 'done'
}

export function ReplyPanel({
  address,
  name,
  prompt,
  status,
  disabled,
  onSent,
  onPromptChanged,
  send = sendReply,
}: ReplyPanelProps) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [draft, setDraft] = useState<Draft>({ kind: '', text: '' })
  const [pick, setPick] = useState<Pick | null>(null)

  if (prompt.kind === 'none' || status === 'working') return null
  const waiting = prompt

  async function submit(action: ReplyAction) {
    setBusy(true)
    setPending(null)
    setNotice(null)
    setAnnouncement(null)
    const result = await send(address, {
      replyId: crypto.randomUUID(),
      fingerprint: waiting.fingerprint,
      action,
    })
    if (result.kind === 'reloading') return
    setBusy(false)
    if (result.kind === 'sent') {
      setDraft({ kind: '', text: '' })
      setAnnouncement('Sent')
      onSent()
    } else if (result.kind === 'unsure') {
      setNotice(result.message)
      onSent()
    } else if (result.kind === 'prompt_changed') {
      setNotice(CHANGED)
      onPromptChanged(result.prompt)
    } else {
      setNotice(result.message)
    }
  }

  function confirm(message: string, action: ReplyAction) {
    setNotice(null)
    setPending({ fingerprint: waiting.fingerprint, message, action })
  }

  function pickOption(option: PromptOption) {
    const action: ReplyAction = { type: 'option', n: option.n }
    if (option.approving) {
      confirm(
        `Send "${option.label}" to ${name}? It will run the request shown in the output above.`,
        action
      )
    } else {
      void submit(action)
    }
  }

  function pressKey(key: ReplyKey) {
    const action: ReplyAction = { type: 'keys', keys: [key] }
    if (key === 'esc' && isDraftScreen(status)) {
      confirm(
        `Send "${KEY_LABELS[key]}" to ${name}? If this session is still running, Esc interrupts it; check the output above.`,
        action
      )
    } else if (key === 'esc') {
      void submit(action)
    } else {
      confirm(
        `Send "${KEY_LABELS[key]}" to ${name}? This screen may be asking for permission; check the output above.`,
        action
      )
    }
  }

  function sendText(box: TextBox, value: string) {
    const action = box.action(value)
    if (box.confirmFirst) {
      confirm(
        `Send "${value}" and press Enter in ${name}? This screen may be asking for permission; check the output above.`,
        action
      )
    } else {
      void submit(action)
    }
  }

  const confirming =
    pending !== null && pending.fingerprint === waiting.fingerprint ? pending : null
  const locked = disabled || busy || confirming !== null

  const answerable = answerableFor(waiting)
  const pickedN =
    pick !== null && pick.fingerprint === waiting.fingerprint ? pick.n : answerable?.options[0]?.n
  const picked = answerable?.options.find((option) => option.n === pickedN) ?? null
  const freeTextOpen = waiting.kind === 'choice' && pickedN === waiting.freeTextOption
  const text = textBoxFor(waiting, status, freeTextOpen)

  return (
    <section className="reply-panel" aria-label="Reply">
      {answerable !== null && (
        <>
          {answerable.title !== null && <p className="reply-title">{answerable.title}</p>}
          <AnswerList
            question={answerable.question}
            options={answerable.options}
            picked={picked?.n ?? 0}
            disabled={locked}
            onPick={(n) => setPick({ fingerprint: waiting.fingerprint, n })}
          />
          {picked !== null && !freeTextOpen && (
            <SendAnswer option={picked} disabled={locked} onSend={() => pickOption(picked)} />
          )}
        </>
      )}
      {waiting.kind === 'unrecognized' && (
        <>
          <p className="reply-question">{UNREAD_HINT}</p>
          {isDraftScreen(status) ? (
            <>
              <p className="reply-hint">
                The prompt box may hold a draft typed in the terminal, so only Esc is offered.
              </p>
              <Keypad keys={ESC_ONLY} disabled={locked} onPress={pressKey} />
            </>
          ) : (
            <Keypad disabled={locked} onPress={pressKey} />
          )}
        </>
      )}
      {text !== null && (
        <TextReply
          label={text.label}
          value={draft.kind === waiting.kind ? draft.text : ''}
          newlines={text.newlines}
          commands={text.commands}
          disabled={locked}
          onChange={(value) => setDraft({ kind: waiting.kind, text: value })}
          onSend={(value) => sendText(text, value)}
        />
      )}
      {confirming !== null && (
        <ConfirmPanel
          key={confirming.message}
          message={confirming.message}
          disabled={disabled || busy}
          onCancel={() => setPending(null)}
          onSend={() => void submit(confirming.action)}
        />
      )}
      {notice !== null && (
        <p className="reply-notice" role="status">
          {notice}
        </p>
      )}
      {announcement !== null && (
        <p className="visually-hidden" role="status">
          {announcement}
        </p>
      )}
    </section>
  )
}
