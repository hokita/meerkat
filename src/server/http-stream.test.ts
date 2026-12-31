import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  boardWith,
  emptyBoard,
  harness,
  openStream,
  runCleanups,
} from '../../test-support/http-harness.js'

afterEach(runCleanups)

describe('GET /api/events', () => {
  it('streams connection then board, then updates, and unsubscribes on close', async () => {
    const h = await harness()
    const stream = await openStream(h)
    expect(stream.res.headers['content-type']).toBe('text/event-stream; charset=utf-8')
    expect(stream.res.headers['cache-control']).toBe('no-cache')
    const first = await stream.until('event: board')
    expect(first.startsWith('retry: 2000\n')).toBe(true)
    expect(first).toContain('event: connection\ndata: {"herdr":"connected"}\n\n')
    expect(first).toContain(`event: board\ndata: ${JSON.stringify(emptyBoard)}\n\n`)
    expect(first.indexOf('event: connection')).toBeLessThan(first.indexOf('event: board'))

    const next = boardWith('t9')
    h.stub.emit({ herdr: 'connected', board: next, workers: [] })
    const after = await stream.until('t9')
    expect(after).toContain(`event: board\ndata: ${JSON.stringify(next)}\n\n`)

    expect(h.stub.listeners.size).toBe(1)
    stream.close()
    await vi.waitFor(() => expect(h.stub.listeners.size).toBe(0))
  })

  it('reports a disconnected Herdr on the connection event', async () => {
    const h = await harness({ state: { herdr: 'disconnected', board: emptyBoard, workers: [] } })
    const stream = await openStream(h)
    expect(await stream.until('event: board')).toContain('data: {"herdr":"disconnected"}')
  })

  it('reports a connecting Herdr on the connection event', async () => {
    const h = await harness({ state: { herdr: 'connecting', board: emptyBoard, workers: [] } })
    const stream = await openStream(h)
    expect(await stream.until('event: board')).toContain('data: {"herdr":"connecting"}')
  })

  it('sends a ping event the page can see', async () => {
    const h = await harness({ heartbeatMs: 20 })
    const stream = await openStream(h)
    await stream.until('event: ping\ndata: {}\n\n')
  })
})
