import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { readSelection, useSelection, withSelection } from './selection'

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('readSelection', () => {
  it('reads the address from s', () => {
    expect(readSelection('?s=t3')).toBe('t3')
  })

  it('has no selection without s or with an empty s', () => {
    expect(readSelection('')).toBeNull()
    expect(readSelection('?x=1')).toBeNull()
    expect(readSelection('?s=')).toBeNull()
  })

  it('decodes an encoded address', () => {
    expect(readSelection('?s=a%20b%26c')).toBe('a b&c')
  })
})

describe('withSelection', () => {
  it('sets s and keeps other parameters', () => {
    expect(withSelection('?x=1', 't3')).toBe('?x=1&s=t3')
    expect(withSelection('?s=t1', 't3')).toBe('?s=t3')
  })

  it('removes s', () => {
    expect(withSelection('?s=t3', null)).toBe('')
    expect(withSelection('?x=1&s=t3', null)).toBe('?x=1')
  })

  it('round-trips an address with reserved characters', () => {
    expect(readSelection(withSelection('', 'a b&c'))).toBe('a b&c')
  })
})

describe('useSelection', () => {
  it('starts from the URL', () => {
    window.history.replaceState(null, '', '/?s=t3')
    const { result } = renderHook(() => useSelection())
    expect(result.current.selected).toBe('t3')
  })

  it('adds a history entry when a session opens from the list, and replaces it after', () => {
    const { result } = renderHook(() => useSelection())
    const before = window.history.length
    act(() => result.current.select('t3'))
    expect(window.location.search).toBe('?s=t3')
    expect(window.history.length).toBe(before + 1)
    act(() => result.current.select('t4'))
    expect(window.location.search).toBe('?s=t4')
    expect(window.history.length).toBe(before + 1)
    expect(result.current.selected).toBe('t4')
  })

  it('clears the selection from the URL', () => {
    window.history.replaceState(null, '', '/?s=t3')
    const { result } = renderHook(() => useSelection())
    act(() => result.current.clear())
    expect(window.location.search).toBe('')
    expect(result.current.selected).toBeNull()
  })

  it('follows the browser back and forward buttons', () => {
    const { result } = renderHook(() => useSelection())
    act(() => {
      window.history.pushState(null, '', '/?s=t9')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(result.current.selected).toBe('t9')
  })
})
