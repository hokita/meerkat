import { describe, expect, it } from 'vitest'
import { readView, withView } from './view'

describe('readView', () => {
  it.each([
    ['', 'projects'],
    ['?view=projects', 'projects'],
    ['?view=sessions', 'sessions'],
    ['?s=t4', 'sessions'],
    ['?view=other', 'projects'],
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
})
