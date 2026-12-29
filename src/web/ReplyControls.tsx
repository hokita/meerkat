import { useEffect, useId, useRef, useState } from 'react'
import { REPLY_KEYS, type PromptOption, type ReplyKey } from '../shared/types'
import { checkReplyText } from './replyApi'

export const KEY_LABELS: Record<ReplyKey, string> = {
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  enter: 'Enter',
  esc: 'Esc',
}

interface ConfirmPanelProps {
  message: string
  disabled: boolean
  onCancel: () => void
  onSend: () => void
}

export function ConfirmPanel({ message, disabled, onCancel, onSend }: ConfirmPanelProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  return (
    <div className="reply-confirm" role="group" aria-label="Confirm reply">
      <p className="reply-confirm-message">{message}</p>
      <div className="reply-row">
        <button
          type="button"
          className="button"
          ref={cancelRef}
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button type="button" className="button reply-send" disabled={disabled} onClick={onSend}>
          Send reply
        </button>
      </div>
    </div>
  )
}

interface AnswerListProps {
  question: string
  options: PromptOption[]
  picked: number
  disabled: boolean
  onPick: (n: number) => void
}

export function AnswerList({ question, options, picked, disabled, onPick }: AnswerListProps) {
  const id = useId()
  return (
    <fieldset className="answers" disabled={disabled}>
      <legend className="reply-question">{question}</legend>
      <div className="answer-rows">
        {options.map((option) => (
          <label key={option.n} className="answer">
            <input
              type="radio"
              name={id}
              checked={option.n === picked}
              aria-labelledby={`${id}-${option.n}-label`}
              aria-describedby={
                option.description === null ? undefined : `${id}-${option.n}-description`
              }
              onChange={() => onPick(option.n)}
            />
            <span className="answer-number" aria-hidden="true">
              {option.n}
            </span>
            <span className="answer-text">
              <span id={`${id}-${option.n}-label`}>{option.label}</span>
              {option.description !== null && (
                <span id={`${id}-${option.n}-description`} className="answer-description">
                  {option.description}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

interface SendAnswerProps {
  option: PromptOption
  disabled: boolean
  onSend: () => void
}

export function SendAnswer({ option, disabled, onSend }: SendAnswerProps) {
  return (
    <div className="reply-row">
      <button type="button" className="button reply-send" disabled={disabled} onClick={onSend}>
        {`Send "${option.label}"`}
      </button>
      {option.approving && <span className="reply-hint">Asks you to confirm before it sends</span>}
    </div>
  )
}

interface KeypadProps {
  keys?: readonly ReplyKey[]
  disabled: boolean
  onPress: (key: ReplyKey) => void
}

export function Keypad({ keys = REPLY_KEYS, disabled, onPress }: KeypadProps) {
  return (
    <div className="reply-keypad" role="group" aria-label="Keys">
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          className="button reply-key"
          disabled={disabled}
          onClick={() => onPress(key)}
        >
          {KEY_LABELS[key]}
        </button>
      ))}
    </div>
  )
}

interface TextReplyProps {
  label: string
  value: string
  newlines: boolean
  commands: boolean
  disabled: boolean
  onChange: (value: string) => void
  onSend: (text: string) => void
}

function looksLikeCommand(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith('!') || trimmed.startsWith('/')
}

export function TextReply({
  label,
  value,
  newlines,
  commands,
  disabled,
  onChange,
  onSend,
}: TextReplyProps) {
  const [problem, setProblem] = useState<string | null>(null)
  const boxId = useId()

  function submit() {
    const found = checkReplyText(value, newlines)
    setProblem(found)
    if (found === null) onSend(value.trim())
  }

  return (
    <div className="reply-text">
      <label className="reply-label" htmlFor={boxId}>
        {label}
      </label>
      <textarea
        id={boxId}
        className="reply-textarea"
        rows={3}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          setProblem(null)
          onChange(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.metaKey) {
            event.preventDefault()
            submit()
          }
        }}
      />
      <div className="reply-row">
        <button type="button" className="button reply-send" disabled={disabled} onClick={submit}>
          {commands && looksLikeCommand(value) ? 'Send as command' : 'Send reply'}
        </button>
        <span className="reply-hint reply-shortcut">⌘↩ sends</span>
      </div>
      {problem !== null && (
        <p className="reply-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
