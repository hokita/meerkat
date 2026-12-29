import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectsView } from '../shared/projects'
import { PROJECTS_POLL_MS, useProjects } from './useProjects'

const view: ProjectsView = {
  waiting: [],
  lanes: [],
  quiet: ['heron'],
  herdr: 'connected',
  sources: [],
}

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useProjects', () => {
  it('starts loading, then holds the fetched view', async () => {
    const fetchProjects = vi.fn().mockResolvedValue(respond(view))

    const { result } = renderHook(() => useProjects(fetchProjects))

    expect(result.current).toEqual({ state: 'loading' })
    await waitFor(() => expect(result.current).toEqual({ state: 'ok', view }))
    expect(fetchProjects).toHaveBeenCalledWith('/api/projects')
  })

  it('fetches again on its interval', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fetchProjects = vi.fn().mockResolvedValue(respond(view))
    renderHook(() => useProjects(fetchProjects))
    await waitFor(() => expect(fetchProjects).toHaveBeenCalledTimes(1))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PROJECTS_POLL_MS)
    })

    expect(fetchProjects).toHaveBeenCalledTimes(2)
  })

  it('fetches again when the page becomes visible', async () => {
    const fetchProjects = vi.fn().mockResolvedValue(respond(view))
    renderHook(() => useProjects(fetchProjects))
    await waitFor(() => expect(fetchProjects).toHaveBeenCalledTimes(1))

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(fetchProjects).toHaveBeenCalledTimes(2))
  })

  it('keeps the last view and reports the server as lost when a fetch fails', async () => {
    const fetchProjects = vi
      .fn()
      .mockResolvedValueOnce(respond(view))
      .mockRejectedValue(new TypeError('offline'))
    const { result } = renderHook(() => useProjects(fetchProjects))
    await waitFor(() => expect(result.current.state).toBe('ok'))

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(result.current).toEqual({ state: 'lost', view }))
  })

  it('treats a body it cannot read as lost', async () => {
    const fetchProjects = vi.fn().mockResolvedValue(respond({ lanes: 'no' }))

    const { result } = renderHook(() => useProjects(fetchProjects))

    await waitFor(() => expect(result.current).toEqual({ state: 'lost', view: null }))
  })
})
