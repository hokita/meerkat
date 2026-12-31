import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectsView } from '../shared/projects'
import { StubEventSource } from './stubEventSource'
import { useProjects } from './useProjects'

const view: ProjectsView = { cards: [], herdr: 'connected', sources: [] }
const original = globalThis.EventSource

beforeEach(() => {
  StubEventSource.instances = []
  globalThis.EventSource = StubEventSource
})

afterEach(() => {
  globalThis.EventSource = original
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
    const { result } = renderHook(() => useProjects())
    act(() => source().emit('projects', JSON.stringify(view)))

    act(() => source().emit('error'))
    expect(result.current).toEqual({ state: 'lost', view })

    act(() => source().emit('projects', JSON.stringify(view)))
    expect(result.current).toEqual({ state: 'ok', view })
  })

  it('is lost with nothing to show when the stream fails before any view', () => {
    const { result } = renderHook(() => useProjects())
    act(() => source().emit('error'))
    expect(result.current).toEqual({ state: 'lost', view: null })
  })

  it('ignores a malformed view and closes the stream on unmount', () => {
    const { result, unmount } = renderHook(() => useProjects())
    act(() => source().emit('projects', '{"cards": 3}'))
    expect(result.current).toEqual({ state: 'loading' })

    unmount()
    expect(source().closed).toBe(true)
  })
})
