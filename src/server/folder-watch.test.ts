import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { watchFolder } from './folder-watch.js'

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-watch-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

it('calls back when a file in the folder changes', async () => {
  let changes = 0
  const stop = watchFolder(dir, () => (changes += 1))

  await writeFile(join(dir, 'WAITING.json'), '{"items":[]}')

  await expect.poll(() => changes, { timeout: 5000 }).toBeGreaterThan(0)
  stop()
})

it('does nothing for a folder that does not exist, leaving the poll to find it', () => {
  const stop = watchFolder(join(dir, 'missing'), () => undefined)
  expect(stop).not.toThrow()
})
