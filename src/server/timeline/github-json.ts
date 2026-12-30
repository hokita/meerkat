import { execFile } from 'node:child_process'
import { isRecord } from '../../shared/guards.js'
import type { ParseResult } from '../projects/waiting.js'

export type Json = Record<string, unknown>

const GH_TIMEOUT_MS = 60_000
const GH_MAX_OUTPUT = 64 * 1024 * 1024

class InvalidJson extends Error {}

export function invalid(message: string): InvalidJson {
  return new InvalidJson(message)
}

export function record(value: unknown, what: string): Json {
  if (!isRecord(value)) throw invalid(`${what} is not an object`)
  return value
}

export function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw invalid(`${what} is not text`)
  return value
}

export function nullableText(value: unknown, what: string): string | null {
  return value === null ? null : text(value, what)
}

export function id(value: unknown, what: string): string {
  if (typeof value !== 'number') throw invalid(`${what} is not a number`)
  return String(value)
}

export function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw invalid(`${what} are not a list`)
  return value
}

export function nodes(value: unknown, what: string): unknown[] {
  return list(record(value, what).nodes, `${what} nodes`)
}

export function pages(body: string, what: string): unknown[] {
  return list(JSON.parse(body), what)
}

export function parsed<T>(parse: () => T): ParseResult<T> {
  try {
    return { ok: true, value: parse() }
  } catch (error) {
    if (error instanceof InvalidJson || error instanceof SyntaxError) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}

export function valueOf<T>(result: ParseResult<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

export function gh(command: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: GH_TIMEOUT_MS, maxBuffer: GH_MAX_OUTPUT },
      (error, stdout, stderr) => {
        if (error === null) resolve(stdout)
        else reject(new Error(stderr.trim() || error.message))
      }
    )
  })
}
