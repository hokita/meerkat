import type { Readable } from 'node:stream'
import type { GuardResult } from './guard.js'
import { readBody } from './reply.js'

export interface ApiAnswer {
  status: number
  body: unknown
}

const MAX_BODY_BYTES = 16 * 1024

export async function jsonBody(req: Readable): Promise<{ value: unknown } | ApiAnswer> {
  const body = await readBody(req, MAX_BODY_BYTES)
  if (body.kind === 'too_large') return { status: 413, body: { error: 'body_too_large' } }
  try {
    const value: unknown = JSON.parse(body.text)
    return { value }
  } catch {
    return { status: 400, body: { error: 'invalid_body' } }
  }
}

export function invalid(message: string): ApiAnswer {
  return { status: 400, body: { error: 'invalid', message } }
}

export const METHOD_NOT_ALLOWED: ApiAnswer = { status: 405, body: { error: 'method' } }
export const NOT_FOUND: ApiAnswer = { status: 404, body: { error: 'not_found' } }
export const STORE_INVALID: ApiAnswer = { status: 503, body: { error: 'store_invalid' } }

const GUARD_REFUSALS = {
  forbidden: { status: 403, body: { error: 'forbidden' } },
  unsupported_media: { status: 415, body: { error: 'unsupported_media' } },
} as const

export function guardRefusal(guard: Exclude<GuardResult, 'ok'>): ApiAnswer {
  return GUARD_REFUSALS[guard]
}
