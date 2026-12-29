import { useEffect, useRef, useState } from 'react'
import type { Card, Prompt, ReplyRequest } from '../shared/types'
import { useNow } from './elapsed'
import { ReplyPanel } from './ReplyPanel'
import { SessionMeta } from './SessionMeta'
import { displayOutput } from './output'
import { parseOutput } from './parse'
import type { ReplyResult } from './replyApi'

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
const UNKNOWN_SESSION = 'Herdr has no session at this address. Pick one from the list.'
const OUTPUT_FIRST: ReadonlySet<Prompt['kind']> = new Set(['permission', 'unrecognized'])

interface SessionPaneProps {
  address: string
  card: Card | null
  onBack: () => void
  takeFocus?: boolean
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
    const body = parseOutput(await response.json())
    if (body === null) return failed('error')
    return { address, status, ...body, generation, epoch }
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

export function SessionPane({
  address,
  card,
  onBack,
  takeFocus = false,
  fetchOutput = defaultFetchOutput,
  herdrConnected = false,
  send,
}: SessionPaneProps) {
  const [state, setState] = useState<OutputState | null>(null)
  const [reloads, setReloads] = useState(0)
  const [lastCard, setLastCard] = useState<Card | null>(card)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const now = useNow()

  if (card !== null && card !== lastCard) setLastCard(card)
  const epoch = (card ?? lastCard)?.statusEpoch ?? 0
  const unknown = card === null && lastCard === null

  useEffect(() => {
    if (takeFocus) headingRef.current?.focus()
  }, [takeFocus])

  useEffect(() => {
    if (unknown) return
    let cancelled = false
    void loadOutput(fetchOutput, address, reloads, epoch).then((result) => {
      if (!cancelled) setState((previous) => merge(previous, result))
    })
    return () => {
      cancelled = true
    }
  }, [address, fetchOutput, reloads, epoch, unknown])

  const current = state !== null && state.address === address ? state : null
  const text = current?.text ?? null
  const outputFirst = current !== null && OUTPUT_FIRST.has(current.prompt.kind)

  useEffect(() => {
    const element = scrollRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [text, outputFirst])

  const name = unknown ? address : (lastCard?.name ?? '(unnamed)')
  const message = unknown ? UNKNOWN_SESSION : messageFor(card, current)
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
      {current?.truncated === true && <p className="pane-note">Earlier output is not shown</p>}
      <div className="pane-scroll" ref={scrollRef} role="region" aria-label="Output" tabIndex={0}>
        {text !== null && <pre className="pane-output">{displayOutput(text)}</pre>}
      </div>
    </>
  )

  return (
    <section className="pane" aria-label={`Session ${name}`}>
      <header className="pane-header">
        <a
          className="pane-back"
          href="./"
          onClick={(event) => {
            event.preventDefault()
            onBack()
          }}
        >
          All sessions
        </a>
        <div className="pane-title">
          <div className="pane-heading">
            <h2 className="pane-name" ref={headingRef} tabIndex={-1}>
              {name}
            </h2>
            {lastCard !== null && <SessionMeta card={lastCard} now={now} />}
          </div>
          {!unknown && (
            <button type="button" className="button" disabled={refreshDisabled} onClick={refresh}>
              Refresh
            </button>
          )}
        </div>
      </header>
      {message !== null && <p className="pane-message">{message}</p>}
      {outputFirst && output}
      {panel}
      {!outputFirst && output}
    </section>
  )
}

function merge(previous: OutputState | null, result: OutputState): OutputState {
  if (result.status === 'ok' || previous === null || previous.address !== result.address) {
    return result
  }
  return { ...result, text: previous.text, truncated: previous.truncated }
}
