import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardView } from '../shared/types'
import { autoSelect, useSelection } from './selection'
import { card } from './sessionPaneTestData'

const board: BoardView = {
  waiting: [
    card({ address: 't9', status: 'blocked', since: 500 }),
    card({ address: 't3', status: 'blocked', since: 100 }),
  ],
  done: [card({ address: 't1', status: 'done', since: 10 })],
  working: [],
  idle: [],
}

describe('autoSelect', () => {
  it('picks the waiting session that has waited longest', () => {
    expect(autoSelect(board, null)).toBe('t3')
  })

  it('never replaces a selection, even one that left the board', () => {
    expect(autoSelect(board, 't9')).toBe('t9')
    expect(autoSelect(board, 't1')).toBe('t1')
    expect(autoSelect(board, 'gone')).toBe('gone')
  })

  it('picks nothing while loading or when nothing waits', () => {
    expect(autoSelect(null, null)).toBeNull()
    expect(autoSelect({ ...board, waiting: [] }, null)).toBeNull()
  })
})

describe('useSelection', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('preselect puts the session in the URL without a new history entry', () => {
    const before = window.history.length
    const { result } = renderHook(() => useSelection())
    act(() => result.current.preselect('t3'))
    expect(result.current.selected).toBe('t3')
    expect(window.location.search).toBe('?s=t3')
    expect(window.history.length).toBe(before)
  })
  it('clear keeps the sessions view in the URL of a legacy link', () => {
    window.history.replaceState(null, '', '/?s=t3')
    const { result } = renderHook(() => useSelection())
    act(() => result.current.clear())
    expect(result.current.selected).toBeNull()
    expect(window.location.search).toBe('?view=sessions')
  })
  it('forget drops the selection and leaves the URL for the history entry', () => {
    window.history.replaceState(null, '', '/?view=sessions&s=t3')
    const { result } = renderHook(() => useSelection())
    act(() => result.current.forget())
    expect(result.current.selected).toBeNull()
    expect(window.location.search).toBe('?view=sessions&s=t3')
  })
})
