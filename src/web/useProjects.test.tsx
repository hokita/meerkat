import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectsView } from '../shared/projects'
import { StubEventSource } from './stubEventSource'
import { useProjects } from './useProjects'

const view: ProjectsView = {
  waiting: [],
  cards: [],
  projects: ['lynx'],
  hidden: [],
  herdr: 'connected',
  sources: [],
}
const original = globalThis.EventSource

beforeEach(() => {
  StubEventSource.instances = []
  globalThis.EventSource = StubEventSource
})

afterEach(() => {
  globalThis.EventSource = original
  vi.useRealTimers()
})

function source(): StubEventSource {
  const latest = StubEventSource.instances.at(-1)
  if (latest === undefined) throw new Error('no EventSource')
  return latest
}

describe('useProjects', () => {
  it('listens to the projects stream and holds each view it sends', () => {
    const { result } = renderHook(() => useProjects())
    expect(source().url).toBe('/api/projects/events')
    expect(result.current).toEqual({ state: 'loading' })

    act(() => source().emit('projects', JSON.stringify(view)))
    expect(result.current).toEqual({ state: 'ok', view })

    const next: ProjectsView = { ...view, herdr: 'disconnected' }
    act(() => source().emit('projects', JSON.stringify(next)))
    expect(result.current).toEqual({ state: 'ok', view: next })
  })

  it('keeps the last view while the stream is down, and recovers', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useProjects())
    act(() => source().emit('projects', JSON.stringify(view)))

    act(() => source().emit('error'))
    act(() => vi.advanceTimersByTime(8_000))
    expect(result.current).toEqual({ state: 'lost', view })

    act(() => source().emit('projects', JSON.stringify(view)))
    expect(result.current).toEqual({ state: 'ok', view })
  })

  it('is lost with nothing to show when the stream fails before any view', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useProjects())
    act(() => source().emit('error'))
    act(() => vi.advanceTimersByTime(8_000))
    expect(result.current).toEqual({ state: 'lost', view: null })
  })

  it('ignores a malformed view and closes the stream on unmount', () => {
    const { result, unmount } = renderHook(() => useProjects())
    act(() => source().emit('projects', '{"cards": 3}'))
    expect(result.current).toEqual({ state: 'loading' })

    unmount()
    expect(source().closed).toBe(true)
  })

  it('reopens a stream that has been silent for over 35 s, and takes the whole view again', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useProjects())
    const first = source()
    act(() => first.emit('projects', JSON.stringify(view)))

    act(() => vi.advanceTimersByTime(40_000))

    expect(first.closed).toBe(true)
    expect(StubEventSource.instances).toHaveLength(2)
    const next: ProjectsView = { ...view, herdr: 'disconnected' }
    act(() => source().emit('projects', JSON.stringify(next)))
    expect(result.current).toEqual({ state: 'ok', view: next })
  })

  it('keeps a stream that pings', () => {
    vi.useFakeTimers()
    renderHook(() => useProjects())
    for (let second = 0; second < 90; second += 15) {
      act(() => vi.advanceTimersByTime(15_000))
      act(() => source().emit('ping', '{}'))
    }
    expect(StubEventSource.instances).toHaveLength(1)
  })

  it('reopens at once when the page wakes after 20 s without a word', () => {
    vi.useFakeTimers()
    renderHook(() => useProjects())
    act(() => vi.advanceTimersByTime(5_000))
    act(() => window.dispatchEvent(new Event('online')))
    expect(StubEventSource.instances).toHaveLength(1)

    act(() => vi.advanceTimersByTime(16_000))
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(StubEventSource.instances).toHaveLength(2)
  })

  it('keeps the view without alarm when a woken page gets the stream back within 8 s', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useProjects())
    act(() => source().emit('projects', JSON.stringify(view)))
    act(() => vi.advanceTimersByTime(30_000))
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    act(() => vi.advanceTimersByTime(3_000))
    expect(result.current).toEqual({ state: 'ok', view })
    act(() => source().emit('projects', JSON.stringify(view)))
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current).toEqual({ state: 'ok', view })
  })
})
