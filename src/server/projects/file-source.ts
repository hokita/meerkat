import { readFile, stat } from 'node:fs/promises'
import type { ParseResult } from '../parse-result.js'

export type FileReading<T> =
  | { state: 'ok'; value: T; changedAt: number }
  | { state: 'missing'; path: string }
  | { state: 'invalid'; error: string; value: T | null }

export interface FileSource<T> {
  refresh(): Promise<void>
  current(): FileReading<T>
}

interface FileSourceOptions<T> {
  path: string
  parse: (text: string) => ParseResult<T>
}

function lastGood<T>(reading: FileReading<T>): T | null {
  if (reading.state === 'missing') return null
  return reading.value
}

export function createFileSource<T>({ path, parse }: FileSourceOptions<T>): FileSource<T> {
  let reading: FileReading<T> = { state: 'missing', path }
  let seen: string | null = null

  async function refresh(): Promise<void> {
    let text: string
    let writtenAt: number
    try {
      const info = await stat(path)
      const version = `${info.mtimeMs}:${info.size}`
      if (version === seen) return
      text = await readFile(path, 'utf8')
      seen = version
      writtenAt = info.mtimeMs
    } catch {
      reading = { state: 'missing', path }
      seen = null
      return
    }
    const result = parse(text)
    reading = result.ok
      ? { state: 'ok', value: result.value, changedAt: writtenAt }
      : { state: 'invalid', error: result.error, value: lastGood(reading) }
  }

  return { refresh, current: () => reading }
}
