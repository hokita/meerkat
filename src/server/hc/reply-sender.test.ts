import { afterEach, describe, expect, it } from 'vitest'
import { startFakeHc, type FakeHc } from '../../../test-support/fake-hc.js'
import type { ReplyKey } from '../../shared/types.js'
import { HcTimeoutError } from './client.js'
import { HcProtocolError } from './protocol.js'
import { createReplySender } from './reply-sender.js'

let fake: FakeHc | null = null

async function start(): Promise<FakeHc> {
  fake = await startFakeHc({ terminals: [] })
  return fake
}

afterEach(async () => {
  await fake?.stop()
  fake = null
})

describe('createReplySender', () => {
  it('send pastes text with Enter and no caller', async () => {
    const hc = await start()
    await createReplySender({ socketPath: hc.socketPath }).send('t7', 'continue', false)
    expect(hc.received).toEqual([
      { method: 'terminal.send', params: { terminal: 't7', text: 'continue' } },
    ])
  })

  it('send passes force only when asked', async () => {
    const hc = await start()
    await createReplySender({ socketPath: hc.socketPath }).send('t7', 'Medium', true)
    expect(hc.received).toEqual([
      { method: 'terminal.send', params: { terminal: 't7', text: 'Medium', force: true } },
    ])
  })

  it('keys presses named keys', async () => {
    const hc = await start()
    await createReplySender({ socketPath: hc.socketPath }).keys('t7', ['1', 'enter', 'esc'])
    expect(hc.received).toEqual([
      { method: 'terminal.keys', params: { terminal: 't7', keys: ['1', 'enter', 'esc'] } },
    ])
  })

  it('rejects a key outside the closed list before connecting', async () => {
    const hc = await start()
    const sender = createReplySender({ socketPath: hc.socketPath })
    const bad = ['ctrl+c'] as unknown as ReplyKey[]
    await expect(sender.keys('t7', bad)).rejects.toThrow()
    expect(hc.connectionCount).toBe(0)
  })

  it('rejects with the hc error kind', async () => {
    const hc = await start()
    hc.setReplyError({ kind: 'blocked', message: 'blocked' })
    const failure = await createReplySender({ socketPath: hc.socketPath })
      .send('t7', 'hi', false)
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(HcProtocolError)
    expect((failure as HcProtocolError).kind).toBe('blocked')
  })

  it('waits longer than a read for hc to deliver', async () => {
    const hc = await start()
    hc.setReplyDelay(5200)
    await createReplySender({ socketPath: hc.socketPath }).keys('t7', ['1'])
    expect(hc.received).toHaveLength(1)
  }, 10_000)

  it('times out with HcTimeoutError', async () => {
    const hc = await start()
    hc.setReplyDelay(200)
    const sender = createReplySender({ socketPath: hc.socketPath, timeoutMs: 50 })
    await expect(sender.send('t7', 'hi', false)).rejects.toBeInstanceOf(HcTimeoutError)
  })
})
