import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeTerminal, startFakeHc, type FakeHc } from '../../../test-support/fake-hc.js'
import { MethodNotAllowedError } from './allowlist.js'
import { createHcClient, HcTimeoutError, jsonRpcLine } from './client.js'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.()
})

async function fakeHc(
  opts: Parameters<typeof startFakeHc>[0] = { terminals: [] }
): Promise<FakeHc> {
  const fake = await startFakeHc(opts)
  cleanups.push(() => fake.stop())
  return fake
}

async function silentServer(): Promise<{ socketPath: string; received: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'mk-'))
  const socketPath = join(dir, 'c.sock')
  const sockets: net.Socket[] = []
  const received: string[] = []
  const server = net.createServer((socket) => {
    sockets.push(socket)
    socket.on('data', (chunk) => received.push(chunk.toString()))
  })
  await new Promise<void>((resolve) => server.listen(socketPath, resolve))
  cleanups.push(async () => {
    sockets.forEach((socket) => socket.destroy())
    await new Promise((resolve) => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  })
  return { socketPath, received }
}

describe('jsonRpcLine', () => {
  it('builds one JSON-RPC 2.0 request line', () => {
    expect(jsonRpcLine('meerkat-1', 'terminal.list', {})).toBe(
      '{"jsonrpc":"2.0","id":"meerkat-1","method":"terminal.list","params":{}}\n'
    )
  })
})

describe('request', () => {
  it('sends terminal.list as JSON-RPC 2.0 and resolves with the first line', async () => {
    const silent = await silentServer()
    const client = createHcClient({ socketPath: silent.socketPath, timeoutMs: 50 })
    await expect(client.request('terminal.list', {})).rejects.toBeInstanceOf(HcTimeoutError)
    expect(silent.received.join('')).toBe(
      '{"jsonrpc":"2.0","id":"meerkat-1","method":"terminal.list","params":{}}\n'
    )

    const fake = await fakeHc({ terminals: [fakeTerminal({ address: 't7' })] })
    const line = await createHcClient({ socketPath: fake.socketPath }).request('terminal.list', {})
    expect(line).toContain('"address":"t7"')
    expect(fake.received).toEqual([{ method: 'terminal.list', params: {} }])
    expect(fake.connectionCount).toBe(1)
  })

  it('uses a unique id per request', async () => {
    const fake = await fakeHc()
    const client = createHcClient({ socketPath: fake.socketPath })
    const first = JSON.parse(await client.request('terminal.list', {})) as { id: string }
    const second = JSON.parse(await client.request('terminal.list', {})) as { id: string }
    expect(first.id).toMatch(/^meerkat-\d+$/)
    expect(second.id).not.toBe(first.id)
  })

  it.each(['terminal.send', 'terminal.kill', 'server.stop', 'terminal.run'])(
    'rejects %s before opening any connection',
    async (method) => {
      const fake = await fakeHc()
      const client = createHcClient({ socketPath: fake.socketPath })
      await expect(client.request(method, {})).rejects.toBeInstanceOf(MethodNotAllowedError)
      expect(fake.connectionCount).toBe(0)
    }
  )

  it('rejects with ENOENT when the socket does not exist', async () => {
    const client = createHcClient({ socketPath: join(tmpdir(), 'mk-missing', 'c.sock') })
    await expect(client.request('terminal.list', {})).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('subscribe', () => {
  it('subscribes to everything and relays the snapshot and pushed lines', async () => {
    const fake = await fakeHc({ terminals: [fakeTerminal({ address: 't3' })] })
    const client = createHcClient({ socketPath: fake.socketPath })
    const lines: string[] = []
    const subscription = client.subscribe((line) => lines.push(line))
    cleanups.push(async () => subscription.close())

    await expect.poll(() => lines.length).toBe(1)
    expect(lines[0]).toContain('"address":"t3"')
    expect(fake.received).toEqual([{ method: 'events.subscribe', params: {} }])

    fake.pushStatus('t3', 'done', 5)
    await expect.poll(() => lines.length).toBe(2)
    expect(lines[1]).toContain('"state":"done"')
  })

  it('resolves ended when the server goes away', async () => {
    const fake = await fakeHc()
    const lines: string[] = []
    const subscription = createHcClient({ socketPath: fake.socketPath }).subscribe((line) =>
      lines.push(line)
    )
    await expect.poll(() => lines.length).toBe(1)
    await fake.stop()
    const ended = await subscription.ended
    expect(ended === null || ended instanceof Error).toBe(true)
  })

  it('ends without an error when closed', async () => {
    const fake = await fakeHc()
    const lines: string[] = []
    const subscription = createHcClient({ socketPath: fake.socketPath }).subscribe((line) =>
      lines.push(line)
    )
    await expect.poll(() => lines.length).toBe(1)
    subscription.close()
    expect(await subscription.ended).toBeNull()
  })
})
