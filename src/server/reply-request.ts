import { isRecord } from '../shared/guards.js'
import { replyTextProblem } from '../shared/reply-text.js'
import { REPLY_KEYS, type ReplyAction, type ReplyKey, type ReplyRequest } from '../shared/types.js'

const REPLY_ID = /^[A-Za-z0-9-]{8,64}$/
const FINGERPRINT = /^[0-9a-f]{64}$/
const MAX_KEYS = 9
const MAX_OPTION = 9

function hasExactly(fields: Record<string, unknown>, names: readonly string[]): boolean {
  const keys = Object.keys(fields)
  return keys.length === names.length && names.every((name) => keys.includes(name))
}

function validText(value: unknown, newlines: boolean): string | null {
  if (typeof value !== 'string' || replyTextProblem(value, newlines) !== null) return null
  return value.trim()
}

function isReplyKey(value: unknown): value is ReplyKey {
  return REPLY_KEYS.some((key) => key === value)
}

function validKeys(value: unknown): ReplyKey[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_KEYS) return null
  const keys: ReplyKey[] = []
  for (const key of value) {
    if (!isReplyKey(key)) return null
    keys.push(key)
  }
  return keys
}

function validOption(value: unknown): number | null {
  const valid =
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_OPTION
  return valid ? value : null
}

function parseAction(fields: unknown): ReplyAction | null {
  if (!isRecord(fields)) return null
  const type = fields['type']
  switch (type) {
    case 'option': {
      const n = hasExactly(fields, ['type', 'n']) ? validOption(fields['n']) : null
      return n === null ? null : { type, n }
    }
    case 'keys': {
      const keys = hasExactly(fields, ['type', 'keys']) ? validKeys(fields['keys']) : null
      return keys === null ? null : { type, keys }
    }
    case 'freeText':
    case 'prompt':
    case 'text': {
      const valid = hasExactly(fields, ['type', 'text'])
      const text = valid ? validText(fields['text'], type === 'prompt') : null
      return text === null ? null : { type, text }
    }
    default:
      return null
  }
}

export function parseReplyRequest(body: unknown): ReplyRequest | null {
  if (!isRecord(body) || !hasExactly(body, ['replyId', 'fingerprint', 'action'])) return null
  const { replyId, fingerprint } = body
  if (typeof replyId !== 'string' || !REPLY_ID.test(replyId)) return null
  if (typeof fingerprint !== 'string' || !FINGERPRINT.test(fingerprint)) return null
  const action = parseAction(body['action'])
  return action === null ? null : { replyId, fingerprint, action }
}
