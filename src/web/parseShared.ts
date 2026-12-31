import { isRecord } from '../shared/guards'
import type { SourceState } from '../shared/projects'

const FILE_SOURCES: readonly unknown[] = ['tasks', 'waiting', 'tickets', 'waitingStore']

export const isText = (value: unknown): value is string => typeof value === 'string'
export const isNullableText = (value: unknown): boolean => value === null || isText(value)
export const isTime = (value: unknown): boolean =>
  typeof value === 'number' && Number.isFinite(value)

export function isListOf<T>(value: unknown, check: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(check)
}

export function isSource(value: unknown): value is SourceState {
  if (!isRecord(value)) return false
  const file = FILE_SOURCES.includes(value.source)
  const github = value.source === 'github'
  switch (value.state) {
    case 'ok':
      return (file && isTime(value.changedAt)) || (github && isTime(value.checkedAt))
    case 'missing':
      return file && isText(value.path)
    case 'invalid':
      return file && isText(value.error)
    case 'loading':
      return github
    case 'unreachable':
      return github && isText(value.error) && (value.checkedAt === null || isTime(value.checkedAt))
    default:
      return false
  }
}
