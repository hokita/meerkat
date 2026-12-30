import { describe, expect, it } from 'vitest'
import { readView, withView } from './view'

describe('readView', () => {
  it.each([
    ['', 'projects'],
    ['?view=projects', 'projects'],
    ['?view=sessions', 'sessions'],
    ['?s=t4', 'sessions'],
    ['?view=other', 'projects'],
    ['?view=timeline', 'timeline'],
    ['?view=timeline&range=today&repo=lynx', 'timeline'],
  ])('reads %j as %s', (search, view) => {
    expect(readView(search)).toBe(view)
  })
})

describe('withView', () => {
  it('opens the sessions view, keeping a selection', () => {
    expect(withView('?s=t4', 'sessions')).toBe('?s=t4&view=sessions')
  })

  it('opens the sessions view on one session', () => {
    expect(withView('', 'sessions', 't9')).toBe('?view=sessions&s=t9')
  })

  it('returns to projects by dropping the view and the selection', () => {
    expect(withView('?view=sessions&s=t4', 'projects')).toBe('')
  })

  it('opens the timeline, dropping a session selection', () => {
    expect(withView('?view=sessions&s=t4', 'timeline')).toBe('?view=timeline')
  })

  it('drops the timeline filters when leaving the timeline', () => {
    expect(withView('?view=timeline&range=today&repo=lynx', 'projects')).toBe('')
    expect(withView('?view=timeline&range=today', 'sessions', 't1')).toBe('?view=sessions&s=t1')
  })
})
