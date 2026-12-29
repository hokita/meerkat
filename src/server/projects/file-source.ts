import { readFile, stat } from 'node:fs/promises'
import type { ParseResult } from './waiting.js'

export type FileReading<T> =
  | { state: 'ok'; value: T; checkedAt: number }
  | { state: 'missing'; path: string }
  | { state: 'invalid'; error: string; value: T | null }

export interface FileSource<T> {
  refresh(): Promise<void>
  current(): FileReading<T>
}

interface FileSourceOptions<T> {
  path: string
  parse: (text: string) => ParseResult<T>
  now: () => number
}

function lastGood<T>(reading: FileReading<T>): T | null {
  if (reading.state === 'missing') return null
  return reading.value
}

export function createFileSource<T>({ path, parse, now }: FileSourceOptions<T>): FileSource<T> {
  let reading: FileReading<T> = { state: 'missing', path }
  let seen: string | null = null

  async function refresh(): Promise<void> {
    let text: string
    try {
      const info = await stat(path)
      const version = `${info.mtimeMs}:${info.size}`
      if (version === seen) {
        if (reading.state === 'ok') reading = { ...reading, checkedAt: now() }
        return
      }
      text = await readFile(path, 'utf8')
      seen = version
    } catch {
      reading = { state: 'missing', path }
      seen = null
      return
    }
    const result = parse(text)
    reading = result.ok
      ? { state: 'ok', value: result.value, checkedAt: now() }
      : { state: 'invalid', error: result.error, value: lastGood(reading) }
  }

  return { refresh, current: () => reading }
}
