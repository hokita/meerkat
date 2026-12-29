import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProgressPoller, type ProgressPoller } from './progress-poller.js'

interface Deferred {
  resolve: (value: string | null) => void
  reject: (error: Error) => void
  promise: Promise<string | null>
}

function deferred(): Deferred {
  let resolve!: (value: string | null) => void
  let reject!: (error: Error) => void
  const promise = new Promise<string | null>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { resolve, reject, promise }
}

function nth<T>(items: T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new Error(`no item at ${index}; ${items.length} so far`)
  return item
}

function setup() {
  const calls: string[] = []
  const pending: Deferred[] = []
  const progress: Array<[string, string]> = []
  const poller = createProgressPoller({
    read: (address) => {
      calls.push(address)
      const d = deferred()
      pending.push(d)
      return d.promise
    },
    onProgress: (address, text) => progress.push([address, text]),
  })
  return { poller, calls, pending, progress }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

describe('createProgressPoller', () => {
  let active: ProgressPoller | undefined

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    active?.stop()
    active = undefined
    vi.useRealTimers()
  })

  it('reads every pane on first sync', async () => {
    const { poller, calls, pending, progress } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'idle' },
    ])
    await settle()
    expect(calls).toEqual(['a'])
    nth(pending, 0).resolve('text a')
    await settle()
    expect(calls).toEqual(['a', 'b'])
    nth(pending, 1).resolve('text b')
    await settle()
    expect(progress).toEqual([
      ['a', 'text a'],
      ['b', 'text b'],
    ])
  })

  it('re-reads working panes every 10 s, not idle ones', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'idle' },
    ])
    await settle()
    nth(pending, 0).resolve('x')
    await settle()
    nth(pending, 1).resolve('y')
    await settle()
    expect(calls).toEqual(['a', 'b'])

    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toEqual(['a', 'b', 'a'])
    nth(pending, 2).resolve('x')
    await settle()

    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toEqual(['a', 'b', 'a', 'a'])
  })

  it('re-reads blocked panes every 10 s, since their prompt can change without a status change', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'blocked' },
      { address: 'b', status: 'done' },
    ])
    await settle()
    nth(pending, 0).resolve('x')
    await settle()
    nth(pending, 1).resolve('y')
    await settle()
    expect(calls).toEqual(['a', 'b'])

    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toEqual(['a', 'b', 'a'])
  })

  it('reads a pane when its status changes', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'idle' },
    ])
    await settle()
    nth(pending, 0).resolve('x')
    await settle()
    nth(pending, 1).resolve('y')
    await settle()

    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'done' },
    ])
    await settle()
    expect(calls).toEqual(['a', 'b', 'b'])
    nth(pending, 2).resolve('z')
    await settle()

    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'done' },
    ])
    await settle()
    expect(calls).toEqual(['a', 'b', 'b'])
  })

  describe('follow-up read after leaving working', () => {
    async function start(status: 'working' | 'idle') {
      const ctx = setup()
      active = ctx.poller
      ctx.poller.sync([{ address: 'a', status }])
      await settle()
      nth(ctx.pending, 0).resolve('x')
      await settle()
      return ctx
    }

    it('reads once more at the next tick after working becomes done', async () => {
      const { poller, calls, pending } = await start('working')
      poller.sync([{ address: 'a', status: 'done' }])
      await settle()
      expect(calls).toEqual(['a', 'a'])
      nth(pending, 1).resolve('y')
      await settle()

      await vi.advanceTimersByTimeAsync(10_000)
      expect(calls).toEqual(['a', 'a', 'a'])
      nth(pending, 2).resolve('z')
      await settle()

      await vi.advanceTimersByTimeAsync(10_000)
      expect(calls).toEqual(['a', 'a', 'a'])
    })

    it('does not follow up when the pane was not working', async () => {
      const { poller, calls, pending } = await start('idle')
      poller.sync([{ address: 'a', status: 'done' }])
      await settle()
      nth(pending, 1).resolve('y')
      await settle()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(calls).toEqual(['a', 'a'])
    })

    it('drops the follow-up when the pane is removed', async () => {
      const { poller, calls, pending } = await start('working')
      poller.sync([{ address: 'a', status: 'done' }])
      await settle()
      nth(pending, 1).resolve('y')
      await settle()
      poller.sync([])
      await vi.advanceTimersByTimeAsync(10_000)
      expect(calls).toEqual(['a', 'a'])
    })

    it('drops the follow-up when the pane works again', async () => {
      const { poller, calls, pending } = await start('working')
      poller.sync([{ address: 'a', status: 'done' }])
      await settle()
      nth(pending, 1).resolve('y')
      await settle()
      poller.sync([{ address: 'a', status: 'working' }])
      await settle()
      nth(pending, 2).resolve('z')
      await settle()
      poller.sync([{ address: 'a', status: 'done' }])
      await settle()
      nth(pending, 3).resolve('w')
      await settle()
      poller.sync([{ address: 'a', status: 'working' }])
      await settle()
      nth(pending, 4).resolve('v')
      await settle()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(calls).toEqual(['a', 'a', 'a', 'a', 'a', 'a'])
    })
  })

  it('never has two reads in flight', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync(
      Array.from({ length: 60 }, (_, i) => ({ address: `p${i}`, status: 'working' as const }))
    )
    let maxOpen = 0
    for (let i = 0; i < 60; i += 1) {
      await settle()
      maxOpen = Math.max(maxOpen, calls.length - i)
      nth(pending, i).resolve('t')
      await settle()
    }
    expect(maxOpen).toBe(1)
    expect(calls).toHaveLength(60)
  })

  it('does not pile up reads during a slow read', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync([{ address: 'a', status: 'working' }])
    await settle()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(calls).toEqual(['a'])
    nth(pending, 0).resolve('x')
    await settle()
    expect(calls.length).toBeLessThanOrEqual(2)
  })

  it('skips null and failed reads', async () => {
    const { poller, calls, pending, progress } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'working' },
      { address: 'c', status: 'working' },
    ])
    await settle()
    nth(pending, 0).resolve(null)
    await settle()
    nth(pending, 1).reject(new Error('boom'))
    await settle()
    expect(calls).toEqual(['a', 'b', 'c'])
    expect(progress).toEqual([])
    nth(pending, 2).resolve('ok')
    await settle()
    expect(progress).toEqual([['c', 'ok']])
  })

  it('drops results for panes removed while reading', async () => {
    const { poller, calls, pending, progress } = setup()
    active = poller
    poller.sync([{ address: 'a', status: 'working' }])
    await settle()
    poller.sync([])
    nth(pending, 0).resolve('late')
    await settle()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(progress).toEqual([])
    expect(calls).toEqual(['a'])
  })

  it('stop halts everything', async () => {
    const { poller, calls, pending, progress } = setup()
    active = poller
    poller.sync([
      { address: 'a', status: 'working' },
      { address: 'b', status: 'working' },
    ])
    await settle()
    poller.stop()
    nth(pending, 0).resolve('late')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(progress).toEqual([])
    expect(calls).toEqual(['a'])
  })

  it('keeps one read in flight when onProgress re-syncs with a changed status', async () => {
    const calls: string[] = []
    const pending: Deferred[] = []
    let inFlight = 0
    let maxInFlight = 0
    let resynced = false
    const poller: ProgressPoller = createProgressPoller({
      read: async (address) => {
        calls.push(address)
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        const d = deferred()
        pending.push(d)
        try {
          return await d.promise
        } finally {
          inFlight -= 1
        }
      },
      onProgress: () => {
        if (resynced) return
        resynced = true
        poller.sync([
          { address: 'a', status: 'done' },
          { address: 'b', status: 'working' },
        ])
      },
    })
    active = poller
    poller.sync([{ address: 'a', status: 'working' }])
    await settle()
    nth(pending, 0).resolve('first')
    await settle()
    expect(maxInFlight).toBe(1)
    expect(calls).toEqual(['a', 'a'])
    nth(pending, 1).resolve('second')
    await settle()
    expect(calls).toEqual(['a', 'a', 'b'])
    nth(pending, 2).resolve('third')
    await settle()
    expect(maxInFlight).toBe(1)
    expect(calls).toEqual(['a', 'a', 'b'])
  })

  it('survives a throwing onProgress without an unhandled rejection', async () => {
    const calls: string[] = []
    const pending: Deferred[] = []
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      const poller = createProgressPoller({
        read: (address) => {
          calls.push(address)
          const d = deferred()
          pending.push(d)
          return d.promise
        },
        onProgress: () => {
          throw new Error('listener failed')
        },
      })
      active = poller
      poller.sync([
        { address: 'a', status: 'working' },
        { address: 'b', status: 'working' },
      ])
      await settle()
      nth(pending, 0).resolve('x')
      await settle()
      expect(calls).toEqual(['a', 'b'])
      nth(pending, 1).resolve('y')
      await settle()
      await vi.advanceTimersByTimeAsync(1)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', record)
    }
  })

  it('reads a pane again when its status changes during its read', async () => {
    const { poller, calls, pending } = setup()
    active = poller
    poller.sync([{ address: 'a', status: 'working' }])
    await settle()
    poller.sync([{ address: 'a', status: 'done' }])
    await settle()
    expect(calls).toEqual(['a'])
    nth(pending, 0).resolve('stale')
    await settle()
    expect(calls).toEqual(['a', 'a'])
    nth(pending, 1).resolve('fresh')
    await settle()
    expect(calls).toEqual(['a', 'a'])
  })

  it('stop resolves only after the in-flight read settles', async () => {
    const { poller, pending } = setup()
    active = poller
    poller.sync([{ address: 'a', status: 'working' }])
    await settle()
    let stopped = false
    const stopping = poller.stop().then(() => {
      stopped = true
    })
    await settle()
    expect(stopped).toBe(false)
    nth(pending, 0).resolve('late')
    await stopping
    expect(stopped).toBe(true)
  })
  it('refresh reads a known pane at once', async () => {
    const { poller, calls, pending, progress } = setup()
    active = poller
    poller.sync([{ address: 'a', status: 'blocked' }])
    await settle()
    nth(pending, 0).resolve('first')
    await settle()
    poller.refresh('a')
    await settle()
    expect(calls).toEqual(['a', 'a'])
    nth(pending, 1).resolve('after reply')
    await settle()
    expect(progress.at(-1)).toEqual(['a', 'after reply'])
  })

  it('refresh ignores an unknown pane', async () => {
    const { poller, calls } = setup()
    active = poller
    poller.refresh('nope')
    await settle()
    expect(calls).toEqual([])
  })

  it('refresh does nothing after stop', async () => {
    const { poller, calls, pending } = setup()
    poller.sync([{ address: 'a', status: 'idle' }])
    await settle()
    nth(pending, 0).resolve('x')
    await poller.stop()
    poller.refresh('a')
    await settle()
    expect(calls).toEqual(['a'])
  })

  it('stop resolves immediately when idle', async () => {
    const { poller } = setup()
    await poller.stop()
  })
})
