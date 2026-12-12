import { afterEach, describe, expect, it } from 'vitest'
import { startFakeHc, type FakeHc } from '../../test-support/fake-hc.js'
import { createHcClient } from './hc/client.js'
import { readScreen } from './read-screen.js'

const READ = { terminal: 't7', lines: 120 }

describe('readScreen', () => {
  const fakes: FakeHc[] = []

  afterEach(async () => {
    for (const fake of fakes.splice(0)) await fake.stop()
  })

  async function startFake(reads: Record<string, string> = {}) {
    const fake = await startFakeHc({ terminals: [], reads })
    fakes.push(fake)
    return { fake, client: createHcClient({ socketPath: fake.socketPath }) }
  }

  function readParams(fake: FakeHc): unknown[] {
    return fake.received.filter((r) => r.method === 'terminal.read').map((r) => r.params)
  }

  it('reads 120 lines of history once', async () => {
    const { fake, client } = await startFake({ t7: 'hello' })
    expect(await readScreen(client, 't7')).toEqual({
      kind: 'ok',
      text: 'hello',
      truncated: false,
      screenOnly: false,
    })
    expect(readParams(fake)).toEqual([READ])
  })

  it('marks a screen-only read as truncated without retrying', async () => {
    const { fake, client } = await startFake({ t7: 'hello' })
    fake.setRead('t7', 'hello', 'blocked')
    expect(await readScreen(client, 't7')).toEqual({
      kind: 'ok',
      text: 'hello',
      truncated: true,
      screenOnly: true,
    })
    expect(readParams(fake)).toEqual([READ])
  })

  it('returns gone for a terminal that no longer exists', async () => {
    const { fake, client } = await startFake()
    expect(await readScreen(client, 't7')).toEqual({ kind: 'gone' })
    expect(readParams(fake)).toEqual([READ])
  })
})
