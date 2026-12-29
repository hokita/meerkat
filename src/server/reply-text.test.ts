import { describe, expect, it } from 'vitest'
import { MAX_REPLY_CHARS, replyTextProblem } from '../shared/reply-text.js'

describe('replyTextProblem', () => {
  it('allows up to 4000 characters', () => {
    expect(MAX_REPLY_CHARS).toBe(4000)
  })

  it.each([false, true])('accepts plain text with newlines %s', (newlines) => {
    expect(replyTextProblem('ship it', newlines)).toBeNull()
  })

  it.each([false, true])(
    'accepts 4000 characters counted as code points, newlines %s',
    (newlines) => {
      expect(replyTextProblem('😀'.repeat(4000), newlines)).toBeNull()
    }
  )

  it.each([false, true])('reports blank text as empty, newlines %s', (newlines) => {
    expect(replyTextProblem('  \n ', newlines)).toBe('empty')
  })

  it.each([false, true])('reports 4001 characters as too long, newlines %s', (newlines) => {
    expect(replyTextProblem('x'.repeat(4001), newlines)).toBe('too_long')
  })

  it('reports a line break when newlines are not allowed', () => {
    expect(replyTextProblem('one\ntwo', false)).toBe('line_break')
  })

  it('accepts a line break when newlines are allowed', () => {
    expect(replyTextProblem('one\ntwo', true)).toBeNull()
  })

  it.each([false, true])('reports a control character, newlines %s', (newlines) => {
    expect(replyTextProblem('ok\u0007', newlines)).toBe('control')
  })

  it.each([false, true])('trims before checking, newlines %s', (newlines) => {
    expect(replyTextProblem(`  ${'x'.repeat(4000)}  `, newlines)).toBeNull()
  })
})
