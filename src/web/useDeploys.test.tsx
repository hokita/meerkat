import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeploysView } from '../shared/deploys'
import { useDeploys } from './useDeploys'
import { TIMELINE_POLL_MS, TIMELINE_WARMUP_MS } from './useTimeline'

function respond(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useDeploys', () => {
  it('loads deploys and fetches them again every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const view: DeploysView = { deploys: [], sources: [] }
    const fetchDeploys = vi.fn().mockResolvedValue(respond(view))

    const { result } = renderHook(() => useDeploys(fetchDeploys))

    await waitFor(() => expect(result.current).toEqual({ state: 'ok', view }))
    expect(fetchDeploys).toHaveBeenCalledWith('/api/deploys')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMELINE_POLL_MS)
    })
    expect(fetchDeploys).toHaveBeenCalledTimes(2)
  })

  it('asks again every few seconds while GitHub has not answered yet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const view: DeploysView = { deploys: [], sources: [{ source: 'github', state: 'loading' }] }
    const fetchDeploys = vi.fn().mockResolvedValue(respond(view))

    renderHook(() => useDeploys(fetchDeploys))

    await waitFor(() => expect(fetchDeploys).toHaveBeenCalledTimes(1))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMELINE_WARMUP_MS)
    })
    expect(fetchDeploys).toHaveBeenCalledTimes(2)
  })
})
