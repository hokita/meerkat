import { describe, expect, it } from 'vitest'
import { HC_METHODS } from '../../../test-support/hc-methods.js'
import {
  MethodNotAllowedError,
  READ_METHODS,
  REPLY_METHODS,
  assertReadAllowed,
  assertReplyAllowed,
} from './allowlist.js'

const READ = ['terminal.list', 'terminal.read', 'events.subscribe']
const REPLY = ['terminal.send', 'terminal.keys']

function passes(assert: (method: string) => void, method: string): boolean {
  try {
    assert(method)
    return true
  } catch (error) {
    if (error instanceof MethodNotAllowedError) return false
    throw error
  }
}

describe('allow-lists', () => {
  it('knows the hc 0.1.23 schema methods', () => expect(HC_METHODS.length).toBe(36))

  it('has exactly three read and two reply methods', () => {
    expect(READ_METHODS).toEqual(new Set(READ))
    expect(REPLY_METHODS).toEqual(new Set(REPLY))
  })

  it.each([...HC_METHODS])('routes %s to at most one path', (method) => {
    const read = passes(assertReadAllowed, method)
    const reply = passes(assertReplyAllowed, method)
    expect(read).toBe(READ.includes(method))
    expect(reply).toBe(REPLY.includes(method))
    expect(read && reply).toBe(false)
  })

  it.each([
    'server.stop',
    'server.restart',
    'terminal.run',
    'terminal.kill',
    'terminal.rm',
    'terminal.interrupt',
    'terminal.attach',
    'machine.exec',
    'file.write',
    '',
    'TERMINAL.SEND',
  ])('refuses %s on both paths', (method) => {
    expect(() => assertReadAllowed(method)).toThrow(MethodNotAllowedError)
    expect(() => assertReplyAllowed(method)).toThrow(MethodNotAllowedError)
  })
})
