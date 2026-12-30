import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TimelineView } from '../shared/timeline'
import { TIMELINE_POLL_MS, TIMELINE_WARMUP_MS, useTimeline } from './useTimeline'

const view: TimelineView = { since: '2026-11-30T12:00:00.000Z', lanes: [], sources: [] }

function respond(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useTimeline', () => {
  it('loads the timeline and fetches it again every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fetchTimeline = vi.fn().mockResolvedValue(respond(view))

    const { result } = renderHook(() => useTimeline(fetchTimeline))

    await waitFor(() => expect(result.current).toEqual({ state: 'ok', view }))
    expect(fetchTimeline).toHaveBeenCalledWith('/api/timeline')
    expect(TIMELINE_POLL_MS).toBe(60_000)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMELINE_POLL_MS)
    })
    expect(fetchTimeline).toHaveBeenCalledTimes(2)
  })

  it('treats a body it cannot read as lost', async () => {
    const fetchTimeline = vi.fn().mockResolvedValue(respond({ lanes: 'no' }))

    const { result } = renderHook(() => useTimeline(fetchTimeline))

    await waitFor(() => expect(result.current).toEqual({ state: 'lost', view: null }))
  })

  it('asks again every few seconds while GitHub has not answered yet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const loading: TimelineView = { ...view, sources: [{ source: 'github', state: 'loading' }] }
    const fetchTimeline = vi
      .fn()
      .mockResolvedValueOnce(respond(loading))
      .mockResolvedValue(respond(view))
    renderHook(() => useTimeline(fetchTimeline))
    await waitFor(() => expect(fetchTimeline).toHaveBeenCalledTimes(1))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMELINE_WARMUP_MS)
    })
    expect(fetchTimeline).toHaveBeenCalledTimes(2)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMELINE_WARMUP_MS)
    })
    expect(fetchTimeline).toHaveBeenCalledTimes(2)
  })
})
