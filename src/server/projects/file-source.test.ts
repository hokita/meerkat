import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFileSource } from './file-source.js'

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-file-source-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function numberSource(path: string, reads: string[] = [], now = () => 42) {
  return createFileSource({
    path,
    now,
    parse: (text: string) => {
      reads.push(text)
      const value = Number(text)
      return Number.isNaN(value)
        ? { ok: false, error: `not a number: ${text}` }
        : { ok: true, value }
    },
  })
}

async function writeAt(path: string, text: string, seconds: number): Promise<void> {
  await writeFile(path, text)
  await utimes(path, seconds, seconds)
}

describe('createFileSource', () => {
  it('reports a missing file with its path', async () => {
    const path = join(dir, 'absent.json')
    const source = numberSource(path)

    await source.refresh()

    expect(source.current()).toEqual({ state: 'missing', path })
  })

  it('reads and parses the file', async () => {
    const path = join(dir, 'n.txt')
    await writeFile(path, '7')
    const source = numberSource(path)

    await source.refresh()

    expect(source.current()).toEqual({ state: 'ok', value: 7, changedAt: 42 })
  })

  it('does not read again while the file is unchanged', async () => {
    const path = join(dir, 'n.txt')
    await writeAt(path, '7', 1000)
    const reads: string[] = []
    const source = numberSource(path, reads)

    await source.refresh()
    await source.refresh()

    expect(reads).toEqual(['7'])
  })

  it('keeps the time the file last changed while it stays the same', async () => {
    const path = join(dir, 'n.txt')
    await writeAt(path, '7', 1000)
    let clock = 42
    const source = numberSource(path, [], () => clock)
    await source.refresh()

    clock = 99
    await source.refresh()

    expect(source.current()).toEqual({ state: 'ok', value: 7, changedAt: 42 })
  })

  it('reads again after the file changes', async () => {
    const path = join(dir, 'n.txt')
    await writeAt(path, '7', 1000)
    const source = numberSource(path)
    await source.refresh()

    await writeAt(path, '8', 2000)
    await source.refresh()

    expect(source.current()).toMatchObject({ state: 'ok', value: 8 })
  })

  it('keeps the last good value beside the parse error', async () => {
    const path = join(dir, 'n.txt')
    await writeAt(path, '7', 1000)
    const source = numberSource(path)
    await source.refresh()

    await writeAt(path, 'seven', 2000)
    await source.refresh()

    expect(source.current()).toEqual({ state: 'invalid', error: 'not a number: seven', value: 7 })
  })
})
