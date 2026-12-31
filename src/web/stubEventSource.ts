type SourceListener =
  EventListenerOrEventListenerObject | ((this: EventSource, event: MessageEvent) => unknown)

export class StubEventSource implements EventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: StubEventSource[] = []
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSED = 2
  readonly url: string
  readonly withCredentials = false
  readyState = 0
  closed = false
  onopen: EventSource['onopen'] = null
  onmessage: EventSource['onmessage'] = null
  onerror: EventSource['onerror'] = null
  private readonly listeners = new Map<string, SourceListener[]>()

  constructor(url: string | URL) {
    this.url = String(url)
    StubEventSource.instances.push(this)
  }

  addEventListener<K extends keyof EventSourceEventMap>(
    type: K,
    listener: (this: EventSource, event: EventSourceEventMap[K]) => unknown
  ): void
  addEventListener(
    type: string,
    listener: (this: EventSource, event: MessageEvent) => unknown
  ): void
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void
  addEventListener(type: string, listener: SourceListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  removeEventListener(type: string, listener: SourceListener): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((known) => known !== listener)
    )
  }

  dispatchEvent(event: Event): boolean {
    const message = event instanceof MessageEvent ? event : new MessageEvent(event.type)
    for (const listener of this.listeners.get(event.type) ?? []) {
      if (typeof listener === 'function') listener.call(this, message)
      else listener.handleEvent(message)
    }
    return true
  }

  close() {
    this.closed = true
    this.readyState = 2
  }

  failForGood() {
    this.readyState = 2
    this.emit('error')
  }

  emit(type: string, data?: string) {
    this.dispatchEvent(new MessageEvent(type, { data }))
  }
}
