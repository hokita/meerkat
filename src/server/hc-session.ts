import type { AgentStatus } from '../shared/types.js'
import type { HcClient, HcSubscription } from './hc/client.js'
import {
  parseListResponse,
  parseStreamLine,
  parseSubscribeResult,
  type HcAgent,
  type StreamItem,
} from './hc/protocol.js'
import { createSessionTimers, createWaker } from './hc-session-timers.js'

export interface ReceivedStatus {
  address: string
  status: AgentStatus
  statusMs: number | null
  receivedAt: number
}

type IsKnownAddress = boolean

export interface HcSessionOptions {
  client: HcClient
  now: () => number
  debounceMs: number
  reconcileMs: number
  silenceMs: number
  backoffInitialMs: number
  backoffMaxMs: number
  log: (message: string) => void
  onSnapshot(agents: readonly HcAgent[], received: readonly ReceivedStatus[]): void
  onStatus(status: ReceivedStatus): IsKnownAddress
  onTitle(address: string, title: string | null): void
  onOutage(): void
}

export interface HcSession {
  start(): void
  stop(): Promise<void>
}

class StreamFailure extends Error {}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

interface StreamHooks {
  isStopped(): boolean
  isCurrent(opened: HcSubscription | null): boolean
  onOpened(opened: HcSubscription): void
  onLine(): void
  onItem(item: StreamItem): void
  onFailed(): void
}

function openStream(client: HcClient, hooks: StreamHooks): Promise<HcAgent[]> {
  return new Promise((resolve, reject) => {
    let started = false
    let opened: HcSubscription | null = null
    opened = client.subscribe((line) => {
      if (hooks.isStopped() || !hooks.isCurrent(opened)) return
      hooks.onLine()
      if (!started) {
        started = true
        try {
          resolve(parseSubscribeResult(line))
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)))
        }
        return
      }
      hooks.onItem(parseStreamLine(line))
    })
    hooks.onOpened(opened)
    void opened.ended.then((error) => {
      if (!hooks.isCurrent(opened)) return
      if (started) hooks.onFailed()
      else reject(error ?? new StreamFailure('hc closed the event stream'))
    })
  })
}

interface ListWindow {
  begin(): void
  end(): { received: ReceivedStatus[]; sawEvents: boolean }
  noteEvent(): void
  noteStatus(status: ReceivedStatus): void
}

function createListWindow(): ListWindow {
  let open = false
  let sawEvents = false
  let received: ReceivedStatus[] = []
  return {
    begin() {
      open = true
      sawEvents = false
      received = []
    },
    end() {
      open = false
      const ended = { received, sawEvents }
      received = []
      return ended
    },
    noteEvent() {
      if (open) sawEvents = true
    },
    noteStatus(status) {
      if (open) received.push(status)
    },
  }
}

export function createHcSession(opts: HcSessionOptions): HcSession {
  let running: Promise<void> | null = null
  let stopped = false
  let subscription: HcSubscription | null = null
  let listDue = false
  let streamFailed = false
  let outageLogged = false
  let backoff = opts.backoffInitialMs
  const listWindow = createListWindow()
  let backlog: StreamItem[] | null = null

  const waker = createWaker(() => listDue || streamFailed || stopped)
  const timers = createSessionTimers({
    ...opts,
    isStopped: () => stopped,
    onListDue: () => {
      listDue = true
      waker.signal()
    },
    onSilence: fail,
  })

  function fail(): void {
    streamFailed = true
    waker.signal()
  }

  function adopt(agents: readonly HcAgent[], received: readonly ReceivedStatus[]): void {
    opts.onSnapshot(agents, received)
    outageLogged = false
    timers.armReconcile()
  }

  async function takeList(): Promise<void> {
    listDue = false
    timers.cancelScheduledList()
    listWindow.begin()
    let agents: HcAgent[]
    let ended: ReturnType<ListWindow['end']>
    try {
      agents = parseListResponse(await opts.client.request('terminal.list', {}))
    } finally {
      ended = listWindow.end()
    }
    if (stopped) return
    adopt(agents, ended.received)
    if (ended.sawEvents && !listDue) timers.scheduleList()
  }

  function handleItem(item: StreamItem): void {
    if (item.kind === 'error') {
      fail()
      return
    }
    if (item.kind === 'alive' || item.kind === 'malformed') return
    listWindow.noteEvent()
    if (item.kind === 'status') {
      const status = { ...item, receivedAt: opts.now() }
      if (!opts.onStatus(status)) timers.scheduleList()
      else listWindow.noteStatus(status)
    } else if (item.kind === 'title') {
      opts.onTitle(item.address, item.title)
    } else {
      timers.scheduleList()
    }
  }

  const streamHooks: StreamHooks = {
    isStopped: () => stopped,
    isCurrent: (opened) => opened === subscription,
    onOpened(opened) {
      backlog = []
      subscription = opened
      timers.armSilence()
    },
    onLine: () => timers.armSilence(),
    onItem(item) {
      if (backlog === null) handleItem(item)
      else backlog.push(item)
    },
    onFailed: fail,
  }

  function closeSubscription(): void {
    const closing = subscription
    subscription = null
    closing?.close()
  }

  async function session(): Promise<void> {
    const first = openStream(opts.client, streamHooks)
    first.catch(() => undefined)
    const outcome = await Promise.race([first, waker.wait()])
    if (stopped) return
    if (outcome === 'signal') throw new StreamFailure('hc did not start the event stream')
    adopt(outcome, [])
    const replay = backlog ?? []
    backlog = null
    for (const item of replay) handleItem(item)
    backoff = opts.backoffInitialMs
    while (!stopped) {
      await waker.wait()
      if (stopped) return
      if (streamFailed) throw new StreamFailure('hc event stream ended')
      if (listDue) await takeList()
    }
  }

  async function recover(error: unknown): Promise<void> {
    closeSubscription()
    timers.clear()
    streamFailed = false
    listDue = false
    if (!outageLogged) opts.log(`Herdr not reachable: ${reasonOf(error)}`)
    outageLogged = true
    opts.onOutage()
    await timers.sleep(backoff)
    backoff = Math.min(backoff * 2, opts.backoffMaxMs)
  }

  async function loop(): Promise<void> {
    backoff = opts.backoffInitialMs
    while (!stopped) {
      try {
        await session()
      } catch (error) {
        if (stopped) break
        await recover(error)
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
      timers.clear()
      closeSubscription()
      waker.signal()
      await running
    },
  }
}
