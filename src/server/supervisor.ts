import type { Stage } from '../shared/projects.js'
import type { BoardView, Card, HerdrConnection } from '../shared/types.js'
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
import type { HcClient } from './hc/client.js'
import type { HcAgent } from './hc/protocol.js'
import { createHcSession } from './hc-session.js'
import { createProgressPoller } from './progress-poller.js'
import { readProgress } from './progress.js'

export interface WorkerFacts {
  address: string
  cwd: string
  pid: number | null
  stage: Stage | null
}

export interface SupervisorState {
  herdr: HerdrConnection
  board: BoardView
  workers: WorkerFacts[]
}

function workerFacts({ address, cwd, pid, stage }: HcAgent): WorkerFacts {
  return { address, cwd, pid, stage }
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

export function createSupervisor(opts: SupervisorOptions): Supervisor {
  const { client, home } = opts
  const now = opts.now ?? Date.now

  let board: BoardState = { cards: new Map(), nextEpoch: 0 }
  let herdr: HerdrConnection = 'connecting'
  let workers: WorkerFacts[] = []
  let state: SupervisorState = { herdr, board: toView(board), workers }
  let serialized = JSON.stringify(state)
  const listeners = new Set<(state: SupervisorState) => void>()

  let observationGap = false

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
    state = { herdr, board: toView(board), workers }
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

  const session = createHcSession({
    client,
    now,
    debounceMs: opts.debounceMs ?? 100,
    reconcileMs: opts.reconcileMs ?? 60_000,
    silenceMs: opts.silenceMs ?? 45_000,
    backoffInitialMs: opts.backoffInitialMs ?? 500,
    backoffMaxMs: opts.backoffMaxMs ?? 5000,
    log: opts.log ?? ((message: string) => console.error(message)),
    onSnapshot(agents, received) {
      board = boardFromAgents(
        observationGap ? { cards: new Map(), nextEpoch: board.nextEpoch } : board,
        agents,
        now(),
        home
      )
      observationGap = false
      workers = agents.map(workerFacts)
      for (const status of received) board = applyStatusEvent(board, status, status.receivedAt)
      herdr = 'connected'
      board = expireReplies(board, now())
      publish()
    },
    onStatus(status) {
      if (!board.cards.has(status.address)) return false
      board = applyStatusEvent(board, status, status.receivedAt)
      publish()
      return true
    },
    onTitle(address, title) {
      board = applyTitle(board, address, title)
      publish()
    },
    onOutage() {
      observationGap = true
      herdr = 'disconnected'
      publish()
    },
  })

  return {
    start() {
      session.start()
    },
    async stop() {
      const pollerStopped = poller.stop()
      await Promise.all([session.stop(), pollerStopped])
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
