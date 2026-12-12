import { describe, expect, it } from 'vitest'
import { addressFromSegment, decodeSegment } from './address.js'

describe('addressFromSegment', () => {
  it.each(['t7', 't1b', 't123'])('accepts %s', (segment) => {
    expect(addressFromSegment(segment)).toBe(segment)
  })

  it.each(['w1:p1', 'w1%3Ap1', 'vps%2Ft3', 'T7', 't', 'review', '%E0%A4%A', ''])(
    'refuses %s',
    (segment) => {
      expect(addressFromSegment(segment)).toBeNull()
    }
  )
})

describe('decodeSegment', () => {
  it('returns null for broken percent encoding', () => {
    expect(decodeSegment('%E0%A4%A')).toBeNull()
    expect(decodeSegment('a%20b')).toBe('a b')
  })
})
