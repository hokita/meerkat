import { describe, expect, it } from 'vitest'
import { displayOutput } from './output'

describe('displayOutput', () => {
  it('keeps two blank lines', () => {
    expect(displayOutput('a\n\n\nb')).toBe('a\n\n\nb')
  })

  it('collapses five blank lines to one', () => {
    expect(displayOutput('a\n\n\n\n\n\nb')).toBe('a\n\nb')
  })

  it('treats lines of spaces as blank', () => {
    expect(displayOutput('a\n  \n\n \nb')).toBe('a\n\nb')
  })

  it('keeps trailing prompt lines', () => {
    expect(displayOutput('done\n\n\n\n\n❯ \n? for shortcuts')).toBe('done\n\n❯ \n? for shortcuts')
  })
})
