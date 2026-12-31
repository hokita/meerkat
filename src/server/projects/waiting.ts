import type { WaitingFileItem } from '../../shared/projects.js'
import { isRecord } from '../../shared/guards.js'

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string }

class InvalidWaiting extends Error {}

function optionalText(item: Record<string, unknown>, key: string, position: number): string | null {
  const value = item[key]
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new InvalidWaiting(`item ${position}: ${key} must be text`)
  return value
}

function parseItem(value: unknown, position: number): WaitingFileItem {
  if (!isRecord(value)) throw new InvalidWaiting(`item ${position} must be an object`)
  const { n, text } = value
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
    throw new InvalidWaiting(`item ${position}: n must be a positive whole number`)
  }
  if (typeof text !== 'string' || text.trim() === '') {
    throw new InvalidWaiting(`item ${position}: text must not be empty`)
  }
  const field = (key: string): string | null => optionalText(value, key, position)
  return {
    n,
    text,
    repo: field('repo'),
    task: field('task'),
    pr: field('pr'),
    plan: field('plan'),
    since: field('since'),
  }
}

function parseItems(body: unknown): WaitingFileItem[] {
  if (!isRecord(body) || !Array.isArray(body.items))
    throw new InvalidWaiting('items must be a list')
  const items = body.items.map((value: unknown, i: number) => parseItem(value, i + 1))
  const seen = new Set<number>()
  for (const { n } of items) {
    if (seen.has(n)) throw new InvalidWaiting(`number ${n} is used twice`)
    seen.add(n)
  }
  return items.sort((a, b) => a.n - b.n)
}

export function parseWaiting(text: string): ParseResult<WaitingFileItem[]> {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'not JSON' }
  }
  try {
    return { ok: true, value: parseItems(body) }
  } catch (error) {
    if (error instanceof InvalidWaiting) return { ok: false, error: error.message }
    throw error
  }
}
