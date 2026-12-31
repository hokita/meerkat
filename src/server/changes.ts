export type Subscribe = (listener: () => void) => () => void

export interface Changes {
  notify(): void
  subscribe: Subscribe
}

export function createChanges(): Changes {
  const listeners = new Set<() => void>()
  return {
    notify() {
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function anyOf(...sources: readonly Subscribe[]): Subscribe {
  return (listener) => {
    const stops = sources.map((subscribe) => subscribe(listener))
    return () => {
      for (const stop of stops) stop()
    }
  }
}
