const EVENT_SOURCE_CLOSED = 2
const RECREATE_INITIAL_MS = 1000
const RECREATE_MAX_MS = 10_000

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

  function connect(): void {
    const current = new globalThis.EventSource(url)
    source = current
    current.addEventListener('open', () => {
      delay = RECREATE_INITIAL_MS
      handlers.onOpen()
    })
    current.addEventListener('error', () => {
      handlers.onLost()
      if (current.readyState === EVENT_SOURCE_CLOSED && recreateTimer === null) {
        recreateTimer = setTimeout(() => {
          recreateTimer = null
          connect()
        }, delay)
        delay = Math.min(delay * 2, RECREATE_MAX_MS)
      }
    })
    for (const [name, handle] of Object.entries(handlers.events)) {
      current.addEventListener(name, (event) => handle(dataOf(event)))
    }
  }

  connect()
  return () => {
    if (recreateTimer !== null) clearTimeout(recreateTimer)
    recreateTimer = null
    source?.close()
  }
}
