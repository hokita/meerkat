import { describe, expect, it } from 'vitest'
import { readFilters, withFilters } from './timelineFilters'

describe('readFilters', () => {
  it.each([
    ['', { range: '7d', repo: null }],
    ['?view=timeline&range=today', { range: 'today', repo: null }],
    ['?range=30d&repo=lynx', { range: '30d', repo: 'lynx' }],
    ['?range=year&repo=', { range: '7d', repo: null }],
  ])('reads %j', (search, filters) => {
    expect(readFilters(search)).toEqual(filters)
  })
})

describe('withFilters', () => {
  it('writes the range and repo, leaving out the 7-day default', () => {
    expect(withFilters('?view=timeline', { range: 'today', repo: 'lynx' })).toBe(
      '?view=timeline&range=today&repo=lynx'
    )
    expect(withFilters('?view=timeline&range=today&repo=lynx', { range: '7d', repo: null })).toBe(
      '?view=timeline'
    )
  })
})
