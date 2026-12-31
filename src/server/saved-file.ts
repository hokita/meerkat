import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isRecord } from '../shared/guards.js'
import { createChanges, type Subscribe } from './changes.js'

type SavedReading<S> =
  { state: 'ok'; saved: S; changedAt: number } | { state: 'invalid'; error: string; saved: S }

export type Edit<S, R> = { save: S; answer: R } | { answer: R }

interface StoreInvalid {
  ok: false
  error: 'store_invalid'
}

export interface SavedFile<S> {
  load(): Promise<void>
  reloadIfInvalid(): Promise<void>
  reading(): SavedReading<S>
  edit<R>(change: (saved: S) => Edit<S, R>): Promise<R | StoreInvalid>
  onChange: Subscribe
}

interface SavedFileOptions<S> {
  path: string
  now: () => number
  empty: S
  parse: (text: string) => S | string
}

const FILE_MODE = 0o600
const DIR_MODE = 0o700
const STORE_INVALID: StoreInvalid = { ok: false, error: 'store_invalid' }

function isFileMissing(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT'
}

export function parseJson(text: string): { value: unknown } | string {
  try {
    const value: unknown = JSON.parse(text)
    return { value }
  } catch (error) {
    return error instanceof Error ? error.message : 'not JSON'
  }
}

export function createSavedFile<S>({ path, now, empty, parse }: SavedFileOptions<S>): SavedFile<S> {
  let saved = empty
  let problem: string | null = null
  let changedAt = 0
  let queue: Promise<unknown> = Promise.resolve()
  const changes = createChanges()

  async function persist(next: S): Promise<void> {
    await mkdir(dirname(path), { recursive: true, mode: DIR_MODE })
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: FILE_MODE })
    await rename(temporary, path)
    saved = next
    changedAt = now()
    changes.notify()
  }

  function serial<T>(write: () => Promise<T>): Promise<T> {
    const result = queue.then(write)
    queue = result.catch(() => undefined)
    return result
  }

  async function load(): Promise<void> {
    let text: string
    let writtenAt: number
    try {
      text = await readFile(path, 'utf8')
      writtenAt = (await stat(path)).mtimeMs
    } catch (error) {
      if (!isFileMissing(error)) throw error
      problem = null
      changedAt = now()
      return
    }
    const parsed = parse(text)
    if (typeof parsed === 'string') {
      problem = parsed
      return
    }
    problem = null
    saved = parsed
    changedAt = writtenAt
  }

  return {
    onChange: changes.subscribe,
    load: () => serial(load),
    reloadIfInvalid: () => serial(async () => (problem === null ? undefined : load())),
    reading() {
      return problem === null
        ? { state: 'ok', saved, changedAt }
        : { state: 'invalid', error: problem, saved }
    },
    edit(change) {
      return serial(async () => {
        if (problem !== null) return STORE_INVALID
        const edit = change(saved)
        if ('save' in edit) await persist(edit.save)
        return edit.answer
      })
    },
  }
}
