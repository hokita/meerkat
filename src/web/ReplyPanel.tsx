import { useState } from 'react'
import type { AgentStatus, Prompt, PromptOption, ReplyAction, ReplyKey } from '../shared/types'
import { sendReply } from './replyApi'
import { AnswerList, ConfirmPanel, Keypad, SendAnswer, TextReply } from './ReplyControls'
import { isDraftScreen, useReplyFlow, type SendReply } from './useReplyFlow'

interface ReplyPanelProps {
  address: string
  name: string
  prompt: Prompt
  status: AgentStatus
  disabled: boolean
  onSent: () => void
  onPromptChanged: (prompt: Prompt) => void
  send?: SendReply
}

type Waiting = Exclude<Prompt, { kind: 'none' }>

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

interface UnreadKeysProps {
  status: AgentStatus
  disabled: boolean
  onPress: (key: ReplyKey) => void
}

function UnreadKeys({ status, disabled, onPress }: UnreadKeysProps) {
  return (
    <>
      <p className="reply-question">{UNREAD_HINT}</p>
      {isDraftScreen(status) ? (
        <>
          <p className="reply-hint">
            The prompt box may hold a draft typed in the terminal, so only Esc is offered.
          </p>
          <Keypad keys={ESC_ONLY} disabled={disabled} onPress={onPress} />
        </>
      ) : (
        <Keypad disabled={disabled} onPress={onPress} />
      )}
    </>
  )
}

function ReplyStatus({
  notice,
  announcement,
}: {
  notice: string | null
  announcement: string | null
}) {
  return (
    <>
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
    </>
  )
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
  const flow = useReplyFlow({ address, name, prompt, status, send, onSent, onPromptChanged })
  const [pick, setPick] = useState<Pick | null>(null)

  if (prompt.kind === 'none' || status === 'working') return null
  const waiting = prompt
  const { busy, confirming } = flow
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
            <SendAnswer option={picked} disabled={locked} onSend={() => flow.pickOption(picked)} />
          )}
        </>
      )}
      {waiting.kind === 'unrecognized' && (
        <UnreadKeys status={status} disabled={locked} onPress={flow.pressKey} />
      )}
      {text !== null && (
        <TextReply
          label={text.label}
          value={flow.draftFor(waiting.kind)}
          newlines={text.newlines}
          commands={text.commands}
          disabled={locked}
          onChange={(value) => flow.editDraft(waiting.kind, value)}
          onSend={(value) =>
            flow.sendText({ action: text.action(value), confirmFirst: text.confirmFirst }, value)
          }
        />
      )}
      {confirming !== null && (
        <ConfirmPanel
          key={confirming.message}
          message={confirming.message}
          disabled={disabled || busy}
          onCancel={flow.cancel}
          onSend={() => void flow.submit(confirming.action)}
        />
      )}
      <ReplyStatus notice={flow.notice} announcement={flow.announcement} />
    </section>
  )
}
