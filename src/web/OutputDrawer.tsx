import { useEffect, useRef, useState } from 'react'
import type { Card, Prompt, ReplyRequest } from '../shared/types'
import { useNow } from './elapsed'
import { ReplyPanel } from './ReplyPanel'
import { SessionMeta } from './SessionMeta'
import { parsePrompt, type ReplyResult } from './replyApi'
import { useFocusTrap } from './useFocusTrap'

type OutputStatus = 'ok' | 'closed' | 'unreachable' | 'error'

interface OutputState {
  address: string
  status: OutputStatus
  text: string | null
  truncated: boolean
  prompt: Prompt
  generation: number
  epoch: number
}

const NO_PROMPT: Prompt = { kind: 'none' }
const OUTPUT_FIRST: ReadonlySet<Prompt['kind']> = new Set(['permission', 'unrecognized'])

interface OutputDrawerProps {
  address: string
  card: Card | null
  onClose: () => void
  fetchOutput?: (address: string) => Promise<Response>
  herdrConnected?: boolean
  send?: (address: string, request: ReplyRequest) => Promise<ReplyResult>
}

function defaultFetchOutput(address: string): Promise<Response> {
  return fetch('/api/sessions/' + encodeURIComponent(address) + '/output')
}

function statusFor(response: Response): OutputStatus {
  if (response.ok) return 'ok'
  if (response.status === 404) return 'closed'
  if (response.status === 503) return 'unreachable'
  return 'error'
}

async function loadOutput(
  fetchOutput: (address: string) => Promise<Response>,
  address: string,
  generation: number,
  epoch: number
): Promise<OutputState> {
  const failed = (status: OutputStatus): OutputState => ({
    address,
    status,
    text: null,
    truncated: false,
    prompt: NO_PROMPT,
    generation,
    epoch,
  })
  try {
    const response = await fetchOutput(address)
    const status = statusFor(response)
    if (status !== 'ok') return failed(status)
    const body = (await response.json()) as { text: string; truncated: boolean; prompt?: unknown }
    return {
      address,
      status,
      text: body.text,
      truncated: body.truncated,
      prompt: parsePrompt(body.prompt) ?? NO_PROMPT,
      generation,
      epoch,
    }
  } catch {
    return failed('error')
  }
}

function messageFor(card: Card | null, current: OutputState | null): string | null {
  if (card === null || current?.status === 'closed') return 'Session closed'
  if (current === null) return 'Loading…'
  if (current.status === 'unreachable') return 'Herdr is not reachable'
  if (current.status === 'error') return 'Could not load output. Refresh to try again.'
  return null
}

export function OutputDrawer({
  address,
  card,
  onClose,
  fetchOutput = defaultFetchOutput,
  herdrConnected = false,
  send,
}: OutputDrawerProps) {
  const [state, setState] = useState<OutputState | null>(null)
  const [reloads, setReloads] = useState(0)
  const [lastCard, setLastCard] = useState<Card | null>(card)
  const scrollRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const pressedOnBackdrop = useRef(false)
  const now = useNow()
  useFocusTrap(dialogRef)

  if (card !== null && card !== lastCard) setLastCard(card)
  const epoch = (card ?? lastCard)?.statusEpoch ?? 0

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    void loadOutput(fetchOutput, address, reloads, epoch).then((result) => {
      if (!cancelled) setState((previous) => merge(previous, result))
    })
    return () => {
      cancelled = true
    }
  }, [address, fetchOutput, reloads, epoch])

  const current = state !== null && state.address === address ? state : null
  const text = current?.text ?? null
  const outputFirst = current !== null && OUTPUT_FIRST.has(current.prompt.kind)

  useEffect(() => {
    const element = scrollRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [text, outputFirst])

  const name = lastCard?.name ?? '(unnamed)'
  const message = messageFor(card, current)
  const refreshDisabled = card === null || current?.status === 'closed'
  const loading = current === null || current.generation !== reloads
  const stale = current === null || current.epoch !== epoch
  const refresh = () => setReloads((count) => count + 1)

  const panel = card !== null && current !== null && (
    <ReplyPanel
      address={address}
      name={name}
      prompt={current.prompt}
      status={card.status}
      disabled={!herdrConnected || loading || stale}
      onSent={refresh}
      onPromptChanged={(prompt) => {
        setState((previous) => (previous === null ? previous : { ...previous, prompt }))
        refresh()
      }}
      send={send}
    />
  )
  const output = (
    <>
      {current?.truncated === true && <p className="drawer-note">Earlier output is not shown</p>}
      <div className="drawer-scroll" ref={scrollRef} role="region" aria-label="Output" tabIndex={0}>
        {text !== null && <pre className="drawer-output">{text}</pre>}
      </div>
    </>
  )

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (pressedOnBackdrop.current && event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        className="drawer"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Output for ${name}`}
      >
        <header className="drawer-header">
          <div className="drawer-heading">
            <span className="drawer-name">{name}</span>
            {lastCard !== null && <SessionMeta card={lastCard} now={now} />}
          </div>
          <button
            type="button"
            className="drawer-button"
            disabled={refreshDisabled}
            onClick={refresh}
          >
            Refresh
          </button>
          <button type="button" className="drawer-button" ref={closeRef} onClick={onClose}>
            Close
          </button>
        </header>
        {message !== null && <p className="drawer-message">{message}</p>}
        {outputFirst && output}
        {panel}
        {!outputFirst && output}
      </aside>
    </div>
  )
}

function merge(previous: OutputState | null, result: OutputState): OutputState {
  if (result.status === 'ok' || previous === null || previous.address !== result.address) {
    return result
  }
  return { ...result, text: previous.text, truncated: previous.truncated }
}
