export interface Waker {
  signal(): void
  wait(): Promise<'signal'>
}

export function createWaker(isDue: () => boolean): Waker {
  let wake: (() => void) | null = null
  return {
    signal() {
      const resolve = wake
      wake = null
      resolve?.()
    },
    wait() {
      return new Promise((resolve) => {
        if (isDue()) {
          resolve('signal')
          return
        }
        wake = () => resolve('signal')
      })
    },
  }
}

export interface SessionTimerOptions {
  debounceMs: number
  reconcileMs: number
  silenceMs: number
  isStopped: () => boolean
  onListDue: () => void
  onSilence: () => void
}

export interface SessionTimers {
  scheduleList(): void
  cancelScheduledList(): void
  armReconcile(): void
  armSilence(): void
  sleep(ms: number): Promise<void>
  clear(): void
}

export function createSessionTimers(opts: SessionTimerOptions): SessionTimers {
  let debounceTimer: NodeJS.Timeout | null = null
  let reconcileTimer: NodeJS.Timeout | null = null
  let silenceTimer: NodeJS.Timeout | null = null
  let sleepTimer: NodeJS.Timeout | null = null
  let sleepDone: (() => void) | null = null

  return {
    scheduleList() {
      if (debounceTimer !== null || opts.isStopped()) return
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        opts.onListDue()
      }, opts.debounceMs)
    },
    cancelScheduledList() {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      debounceTimer = null
    },
    armReconcile() {
      if (reconcileTimer !== null) clearTimeout(reconcileTimer)
      reconcileTimer = setTimeout(() => {
        reconcileTimer = null
        opts.onListDue()
      }, opts.reconcileMs)
    },
    armSilence() {
      if (silenceTimer !== null) clearTimeout(silenceTimer)
      silenceTimer = setTimeout(() => {
        silenceTimer = null
        opts.onSilence()
      }, opts.silenceMs)
    },
    sleep(ms) {
      return new Promise((resolve) => {
        if (opts.isStopped()) {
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
    },
    clear() {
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
    },
  }
}
