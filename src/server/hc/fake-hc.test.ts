import { afterEach, describe, expect, it } from 'vitest'
import { startFakeHc, type FakeHc } from '../../../test-support/fake-hc.js'
import { requestLine, jsonRpcLine } from './client.js'
import { parseReadResponse, parseReplyResponse } from './protocol.js'

const fakes: FakeHc[] = []

afterEach(async () => {
  while (fakes.length > 0) await fakes.pop()?.stop()
})

async function fake(reads: Record<string, string> = {}): Promise<FakeHc> {
  const started = await startFakeHc({ terminals: [], reads })
  fakes.push(started)
  return started
}

function call(server: FakeHc, method: string, params: object): Promise<string> {
  return requestLine(server.socketPath, jsonRpcLine('x', method, params), 2000)
}

describe('fake hc', () => {
  it('answers reads, screen-only reads and missing terminals', async () => {
    const server = await fake({ t1: 'hello' })
    expect(parseReadResponse(await call(server, 'terminal.read', { terminal: 't1' }))).toEqual({
      kind: 'ok',
      text: 'hello',
      complete: true,
      screenOnly: false,
    })
    server.setRead('t1', 'screen', 'blocked')
    expect(
      parseReadResponse(await call(server, 'terminal.read', { terminal: 't1' }))
    ).toMatchObject({
      screenOnly: true,
    })
    expect(parseReadResponse(await call(server, 'terminal.read', { terminal: 't2' }))).toEqual({
      kind: 'gone',
    })
  })

  it('records input, answers with a turn, and reports reply errors', async () => {
    const server = await fake()
    const inputs: unknown[] = []
    server.onInput((request) => inputs.push(request))
    const sent = await call(server, 'terminal.send', { terminal: 't1', text: 'hi' })
    expect(() => parseReplyResponse(sent)).not.toThrow()
    expect(inputs).toEqual([{ method: 'terminal.send', params: { terminal: 't1', text: 'hi' } }])
    server.setReplyError({ kind: 'blocked', message: 'blocked' })
    const refused = await call(server, 'terminal.keys', { terminal: 't1', keys: ['1'] })
    expect(() => parseReplyResponse(refused)).toThrow(expect.objectContaining({ kind: 'blocked' }))
  })

  it('refuses methods it does not know', async () => {
    const server = await fake()
    expect(await call(server, 'terminal.kill', { terminal: 't1' })).toContain('invalid_params')
  })
})
