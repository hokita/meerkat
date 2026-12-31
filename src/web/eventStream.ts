const EVENT_SOURCE_CLOSED = 2
const RECREATE_INITIAL_MS = 1000
const RECREATE_MAX_MS = 10_000
const SILENCE_MS = 35_000
const WAKE_STALE_MS = 20_000
const WATCHDOG_MS = 5_000
const LOST_GRACE_MS = 8_000
const PING_EVENT = 'ping'
const WAKE_EVENTS = ['online', 'pageshow'] as const

export interface StreamHandlers {
  onOpen: () => void
  onLost: () => void
  events: Record<string, (data: unknown) => void>
}

function dataOf(event: Event): unknown {
  if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return undefined
  try {
    const value: unknown = JSON.parse(event.data)
    return value
  } catch {
    return undefined
  }
}

export function openEventStream(url: string, handlers: StreamHandlers): () => void {
  let source: EventSource | null = null
  let recreateTimer: ReturnType<typeof setTimeout> | null = null
  let delay = RECREATE_INITIAL_MS
  let heardAt = Date.now()
  let lostTimer: ReturnType<typeof setTimeout> | null = null

  const heard = (): void => {
    heardAt = Date.now()
    if (lostTimer !== null) clearTimeout(lostTimer)
    lostTimer = null
  }

  const lostUnlessHeardSoon = (): void => {
    if (lostTimer !== null) return
    lostTimer = setTimeout(() => {
      lostTimer = null
      handlers.onLost()
    }, LOST_GRACE_MS)
  }

  function connect(): void {
    heardAt = Date.now()
    const current = new globalThis.EventSource(url)
    source = current
    current.addEventListener('open', () => {
      heard()
      delay = RECREATE_INITIAL_MS
      handlers.onOpen()
    })
    current.addEventListener('error', () => {
      lostUnlessHeardSoon()
      if (current.readyState === EVENT_SOURCE_CLOSED && recreateTimer === null) {
        recreateTimer = setTimeout(() => {
          recreateTimer = null
          connect()
        }, delay)
        delay = Math.min(delay * 2, RECREATE_MAX_MS)
      }
    })
    current.addEventListener(PING_EVENT, heard)
    for (const [name, handle] of Object.entries(handlers.events)) {
      current.addEventListener(name, (event) => {
        heard()
        handle(dataOf(event))
      })
    }
  }

  function reopenIfSilentFor(ms: number): void {
    if (Date.now() - heardAt <= ms || recreateTimer !== null) return
    source?.close()
    lostUnlessHeardSoon()
    connect()
  }

  const onWake = (): void => {
    if (document.visibilityState === 'visible') reopenIfSilentFor(WAKE_STALE_MS)
  }

  connect()
  const watchdog = setInterval(() => reopenIfSilentFor(SILENCE_MS), WATCHDOG_MS)
  document.addEventListener('visibilitychange', onWake)
  for (const name of WAKE_EVENTS) window.addEventListener(name, onWake)
  return () => {
    clearInterval(watchdog)
    document.removeEventListener('visibilitychange', onWake)
    for (const name of WAKE_EVENTS) window.removeEventListener(name, onWake)
    if (recreateTimer !== null) clearTimeout(recreateTimer)
    if (lostTimer !== null) clearTimeout(lostTimer)
    recreateTimer = null
    lostTimer = null
    source?.close()
  }
}
