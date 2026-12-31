import { isRecord } from '../shared/guards.js'
import type { ParseResult } from './projects/waiting.js'

const LINK_MAX = 2000
export const TICKET_ID = /^k[1-9][0-9]{0,8}$/
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export class InvalidField extends Error {}

export function text(name: string, max: number): (value: unknown) => string {
  return (value) => {
    if (typeof value !== 'string') throw new InvalidField(`${name} must be text`)
    const trimmed = value.trim()
    if (trimmed === '') throw new InvalidField(`${name} must not be empty`)
    if (trimmed.length > max) throw new InvalidField(`${name} must be at most ${max} characters`)
    return trimmed
  }
}

export function nullable<T>(read: (value: unknown) => T): (value: unknown) => T | null {
  return (value) => (value === null ? null : read(value))
}

export function matching(value: unknown, pattern: RegExp, error: string): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !pattern.test(value)) throw new InvalidField(error)
  return value
}

export function project(value: unknown): string | null {
  return matching(value, REPO_NAME, 'project must be a repo name')
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:' && value.length <= LINK_MAX
  } catch {
    return false
  }
}

export function link(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !isHttpsUrl(value)) {
    throw new InvalidField('link must be an https URL')
  }
  return value
}

export function fieldsOf(body: unknown, known: ReadonlySet<string>): Record<string, unknown> {
  if (!isRecord(body)) throw new InvalidField('body must be an object')
  const unknown = Object.keys(body).find((key) => !known.has(key))
  if (unknown !== undefined) throw new InvalidField(`unknown field ${unknown}`)
  return body
}

export function parsed<T>(read: () => T): ParseResult<T> {
  try {
    return { ok: true, value: read() }
  } catch (error) {
    if (error instanceof InvalidField) return { ok: false, error: error.message }
    throw error
  }
}
