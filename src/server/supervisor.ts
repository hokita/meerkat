import type { AgentStatus, BoardView, Card, HerdrConnection } from '../shared/types.js'
import {
  applyProgress,
  applyQuestion,
  applyReply,
  applyStatusEvent,
  applyTitle,
  boardFromAgents,
  bumpEpoch,
  expireReplies,
  toView,
  type BoardState,
} from './board.js'
import type { HcClient, HcSubscription } from './hc/client.js'
import {
  parseListResponse,
  parseStreamLine,
  parseSubscribeResult,
  type HcAgent,
  type StreamItem,
} from './hc/protocol.js'
import { createProgressPoller } from './progress-poller.js'
import { readProgress } from './progress.js'

export interface SupervisorState {
  herdr: HerdrConnection
  board: BoardView
}

export interface Supervisor {
  start(): void
  stop(): Promise<void>
  current(): SupervisorState
  card(address: string): Card | undefined
  recordReply(address: string, summary: string): void
  markSent(address: string): void
  refreshProgress(address: string): void
  onChange(listener: (state: SupervisorState) => void): () => void
}

export interface SupervisorOptions {
  client: HcClient
  home: string
  now?: () => number
  debounceMs?: number
  reconcileMs?: number
  silenceMs?: number
  backoffInitialMs?: number
  backoffMaxMs?: number
  progressIntervalMs?: number
  log?: (message: string) => void
}

class StreamFailure extends Error {}

interface ReceivedStatus {
  address: string
  status: AgentStatus
  statusMs: number | null
  receivedAt: number
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createSupervisor(opts: SupervisorOptions): Supervisor {
  const { client, home } = opts
  const now = opts.now ?? Date.now
  const debounceMs = opts.debounceMs ?? 100
  const reconcileMs = opts.reconcileMs ?? 60_000
  const silenceMs = opts.silenceMs ?? 45_000
  const backoffInitialMs = opts.backoffInitialMs ?? 500
  const backoffMaxMs = opts.backoffMaxMs ?? 5000
  const log = opts.log ?? ((message: string) => console.error(message))

  let board: BoardState = { cards: new Map(), nextEpoch: 0 }
  let herdr: HerdrConnection = 'connecting'
  let state: SupervisorState = { herdr, board: toView(board) }
  let serialized = JSON.stringify(state)
  const listeners = new Set<(state: SupervisorState) => void>()

  let running: Promise<void> | null = null
  let stopped = false
  let subscription: HcSubscription | null = null
  let listDue = false
  let streamFailed = false
  let outageLogged = false
  let observationGap = false
  let backoff = backoffInitialMs
  let listInFlight = false
  let eventsDuringList = false
  let statusesDuringList: ReceivedStatus[] = []
  let backlog: StreamItem[] | null = null
  let wake: (() => void) | null = null
  let debounceTimer: NodeJS.Timeout | null = null
  let reconcileTimer: NodeJS.Timeout | null = null
  let silenceTimer: NodeJS.Timeout | null = null
  let sleepTimer: NodeJS.Timeout | null = null
  let sleepDone: (() => void) | null = null

  const poller = createProgressPoller({
    read: (address) => readProgress(client, address, board.cards.get(address)?.agent ?? null),
    onProgress: (address, summary) => {
      if (summary.progress !== null) board = applyProgress(board, address, summary.progress, now())
      board = applyQuestion(board, address, summary.question)
      publish()
    },
    intervalMs: opts.progressIntervalMs,
  })

  function publish(): void {
    poller.sync(
      herdr === 'connected'
        ? [...board.cards.values()].map((card) => ({ address: card.address, status: card.status }))
        : []
    )
    state = { herdr, board: toView(board) }
    const next = JSON.stringify(state)
    if (next === serialized) return
    serialized = next
    for (const listener of [...listeners]) {
      try {
        listener(state)
      } catch {
        continue
      }
    }
  }

  function signal(): void {
    const resolve = wake
    wake = null
    resolve?.()
  }

  function waitForSignal(): Promise<'signal'> {
    return new Promise((resolve) => {
      if (listDue || streamFailed || stopped) {
        resolve('signal')
        return
      }
      wake = () => resolve('signal')
    })
  }

  function fail(): void {
    streamFailed = true
    signal()
  }

  function scheduleList(): void {
    if (debounceTimer !== null || stopped) return
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      listDue = true
      signal()
    }, debounceMs)
  }

  function armReconcile(): void {
    if (reconcileTimer !== null) clearTimeout(reconcileTimer)
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null
      listDue = true
      signal()
    }, reconcileMs)
  }

  function armSilence(): void {
    if (silenceTimer !== null) clearTimeout(silenceTimer)
    silenceTimer = setTimeout(() => {
      silenceTimer = null
      fail()
    }, silenceMs)
  }

  function clearTimers(): void {
    for (const timer of [debounceTimer, reconcileTimer, silenceTimer, sleepTimer]) {
      if (timer !== null) clearTimeout(timer)
    }
    debounceTimer = null
    reconcileTimer = null
    silenceTimer = null
    sleepTimer = null
    const done = sleepDone
    sleepDone = null
    done?.()
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (stopped) {
        resolve()
        return
      }
      sleepDone = resolve
      sleepTimer = setTimeout(() => {
        sleepTimer = null
        sleepDone = null
        resolve()
      }, ms)
    })
  }

  function adopt(agents: readonly HcAgent[], received: readonly ReceivedStatus[]): void {
    board = boardFromAgents(
      observationGap ? { cards: new Map(), nextEpoch: board.nextEpoch } : board,
      agents,
      now(),
      home
    )
    observationGap = false
    for (const status of received) board = applyStatusEvent(board, status, status.receivedAt)
    herdr = 'connected'
    outageLogged = false
    armReconcile()
    board = expireReplies(board, now())
    publish()
  }

  async function takeList(): Promise<void> {
    listDue = false
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    eventsDuringList = false
    statusesDuringList = []
    listInFlight = true
    let agents: HcAgent[]
    let received: ReceivedStatus[]
    try {
      agents = parseListResponse(await client.request('terminal.list', {}))
    } finally {
      listInFlight = false
      received = statusesDuringList
      statusesDuringList = []
    }
    if (stopped) return
    adopt(agents, received)
    if (eventsDuringList && !listDue) scheduleList()
  }

  function handleItem(item: StreamItem): void {
    if (item.kind === 'error') {
      fail()
      return
    }
    if (item.kind === 'alive' || item.kind === 'malformed') return
    if (listInFlight) eventsDuringList = true
    if (item.kind === 'status' && board.cards.has(item.address)) {
      const receivedAt = now()
      const status = { ...item, receivedAt }
      if (listInFlight) statusesDuringList.push(status)
      board = applyStatusEvent(board, status, receivedAt)
      publish()
    } else if (item.kind === 'title') {
      board = applyTitle(board, item.address, item.title)
      publish()
    } else {
      scheduleList()
    }
  }

  function openStream(): Promise<HcAgent[]> {
    return new Promise((resolve, reject) => {
      let started = false
      let opened: HcSubscription | null = null
      opened = client.subscribe((line) => {
        if (stopped || opened !== subscription) return
        armSilence()
        if (!started) {
          started = true
          try {
            resolve(parseSubscribeResult(line))
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)))
          }
          return
        }
        const item = parseStreamLine(line)
        if (backlog === null) handleItem(item)
        else backlog.push(item)
      })
      backlog = []
      subscription = opened
      armSilence()
      void opened.ended.then((error) => {
        if (opened !== subscription) return
        if (started) fail()
        else reject(error ?? new StreamFailure('hc closed the event stream'))
      })
    })
  }

  function closeSubscription(): void {
    const closing = subscription
    subscription = null
    closing?.close()
  }

  async function session(): Promise<void> {
    const first = openStream()
    first.catch(() => undefined)
    const outcome = await Promise.race([first, waitForSignal()])
    if (stopped) return
    if (outcome === 'signal') throw new StreamFailure('hc did not start the event stream')
    adopt(outcome, [])
    const replay = backlog ?? []
    backlog = null
    for (const item of replay) handleItem(item)
    backoff = backoffInitialMs
    while (!stopped) {
      await waitForSignal()
      if (stopped) return
      if (streamFailed) throw new StreamFailure('hc event stream ended')
      if (listDue) await takeList()
    }
  }

  async function loop(): Promise<void> {
    backoff = backoffInitialMs
    while (!stopped) {
      try {
        await session()
      } catch (error) {
        if (stopped) break
        closeSubscription()
        clearTimers()
        streamFailed = false
        listDue = false
        observationGap = true
        if (!outageLogged) log(`Herdr not reachable: ${reasonOf(error)}`)
        outageLogged = true
        herdr = 'disconnected'
        publish()
        await sleep(backoff)
        backoff = Math.min(backoff * 2, backoffMaxMs)
      }
    }
    closeSubscription()
  }

  return {
    start() {
      if (running !== null) return
      stopped = false
      running = loop()
    },
    async stop() {
      stopped = true
      const pollerStopped = poller.stop()
      clearTimers()
      closeSubscription()
      signal()
      await Promise.all([running, pollerStopped])
    },
    current() {
      return state
    },
    card(address) {
      return board.cards.get(address)
    },
    recordReply(address, summary) {
      if (!board.cards.has(address)) return
      board = applyReply(board, address, summary, now())
      publish()
    },
    markSent(address) {
      if (!board.cards.has(address)) return
      board = bumpEpoch(board, address)
      publish()
    },
    refreshProgress(address) {
      poller.refresh(address)
    },
    onChange(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
