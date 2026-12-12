import type { AgentStatus } from '../shared/types.js'

export interface PolledTerminal {
  address: string
  status: AgentStatus
}

export interface ProgressPoller {
  sync(terminals: readonly PolledTerminal[]): void
  refresh(address: string): void
  stop(): Promise<void>
}

export interface ProgressPollerOptions {
  read: (address: string) => Promise<string | null>
  onProgress: (address: string, text: string) => void
  intervalMs?: number
}

const DEFAULT_INTERVAL_MS = 10_000

export function createProgressPoller(opts: ProgressPollerOptions): ProgressPoller {
  const intervalMs = opts.intervalMs ?? DEFAULT_INTERVAL_MS
  let known = new Map<string, AgentStatus>()
  const queue = new Set<string>()
  const followUps = new Set<string>()
  let reading: string | null = null
  let draining = false
  let lastDrain: Promise<void> = Promise.resolve()
  let stopped = false

  async function readOrNull(address: string): Promise<string | null> {
    try {
      return await opts.read(address)
    } catch {
      return null
    }
  }

  function deliver(address: string, text: string): void {
    try {
      opts.onProgress(address, text)
    } catch {
      return
    }
  }

  function drain(): void {
    if (!draining) lastDrain = runDrain()
  }

  async function runDrain(): Promise<void> {
    draining = true
    try {
      while (!stopped) {
        const next = queue.values().next()
        if (next.done) return
        const address = next.value
        queue.delete(address)
        if (!known.has(address)) continue
        reading = address
        const text = await readOrNull(address)
        reading = null
        if (stopped) return
        if (text !== null && known.has(address)) deliver(address, text)
      }
    } finally {
      draining = false
    }
  }

  const timer: NodeJS.Timeout = setInterval(() => {
    for (const [address, status] of known) {
      if (status === 'working' && address !== reading) queue.add(address)
    }
    for (const address of followUps) {
      if (known.get(address) !== 'working') queue.add(address)
    }
    followUps.clear()
    drain()
  }, intervalMs)

  return {
    sync(terminals) {
      if (stopped) return
      const previous = known
      known = new Map(terminals.map((terminal) => [terminal.address, terminal.status]))
      for (const [address, status] of known) {
        if (previous.get(address) === status) continue
        queue.add(address)
        if (previous.get(address) === 'working') followUps.add(address)
      }
      for (const address of followUps) {
        if (known.get(address) === undefined || known.get(address) === 'working') {
          followUps.delete(address)
        }
      }
      drain()
    },
    refresh(address) {
      if (stopped || !known.has(address)) return
      queue.add(address)
      drain()
    },
    stop() {
      stopped = true
      clearInterval(timer)
      queue.clear()
      followUps.clear()
      return lastDrain
    },
  }
}
