import { afterEach, describe, expect, it } from 'vitest'
import { readAccess } from './access'

function meta(content: string): void {
  const element = document.createElement('meta')
  element.name = 'meerkat-access'
  element.content = content
  document.head.append(element)
}

describe('readAccess', () => {
  afterEach(() => document.head.querySelector('meta[name="meerkat-access"]')?.remove())

  it('is read-only only when the server says so', () => {
    meta('read-only')
    expect(readAccess(document)).toBe('read-only')
  })

  it('is full otherwise', () => {
    expect(readAccess(document)).toBe('full')
    meta('full')
    expect(readAccess(document)).toBe('full')
  })
})
