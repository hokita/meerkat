import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LineSplitter } from '../src/server/hc/lines.js'

const MAX_SOCKET_PATH_BYTES = 100
const REPLY_METHODS: ReadonlySet<string> = new Set(['terminal.send', 'terminal.keys'])

export interface ReceivedRequest {
  method: string
  params: unknown
}

interface FakeError {
  kind: string
  message: string
}

export interface FakeHc {
  socketPath: string
  received: ReceivedRequest[]
  connectionCount: number
  setTerminals(terminals: unknown[]): void
  setRead(address: string, text: string | null, why?: string | null): void
  setListDelay(ms: number): void
  setSubscribeError(error: FakeError | null): void
  setSubscribeTrailer(lines: string[]): void
  setReplyError(error: FakeError | null): void
  setReplyDelay(ms: number): void
  onInput(handler: ((request: ReceivedRequest) => void) | null): void
  pushStatus(address: string, state: string | null, statusMs?: number): void
  pushEvent(type: string, address: string, data?: object): void
  pushRaw(line: string): void
  heartbeat(): void
  stop(): Promise<void>
  restart(): Promise<void>
}

export interface FakeHcOptions {
  terminals: unknown[]
  reads?: Record<string, string>
  subscribeDelayMs?: number
}

export interface FakeTerminal {
  address: string
  argv: string[]
  cwd: string
  state: string
  created_ms: number
  screen: string
  cols: number
  rows: number
  name: string | null
  labels: Record<string, string>
  status: { app?: string; state: string; msg?: string } | null
  status_ms: number | null
  title: string
  foreground: { pid: number; name: string; argv: string[]; cwd: string } | null
  turn: number
  parent: string | null
}

let terminalCounter = 0

export function fakeTerminal(partial: Partial<FakeTerminal> = {}): FakeTerminal {
  terminalCounter += 1
  const cwd = partial.cwd ?? `/Users/u/ghq/github.com/example/repo${terminalCounter}`
  return {
    address: `t${terminalCounter}`,
    argv: ['/bin/zsh', '-l'],
    cwd,
    state: 'live',
    created_ms: 1_000,
    screen: 'exact',
    cols: 120,
    rows: 40,
    name: null,
    labels: { where: `repo${terminalCounter} / 1` },
    status: { app: 'claude-code', state: 'idle' },
    status_ms: null,
    title: '',
    foreground: { pid: 100 + terminalCounter, name: 'claude', argv: ['claude'], cwd },
    turn: 0,
    parent: null,
    ...partial,
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function line(body: object): string {
  return `${JSON.stringify({ jsonrpc: '2.0', ...body })}\n`
}

function errorBody(id: unknown, error: FakeError): object {
  return { id, error: { code: -32000, message: error.message, data: { kind: error.kind } } }
}

export async function startFakeHc(options: FakeHcOptions): Promise<FakeHc> {
  let terminals = options.terminals
  let listDelayMs = 0
  let replyDelayMs = 0
  let subscribeError: FakeError | null = null
  let subscribeTrailer: string[] = []
  let replyError: FakeError | null = null
  let inputHandler: ((request: ReceivedRequest) => void) | null = null
  let seq = 100
  let turn = 0
  const reads = new Map<string, { text: string; why: string | null }>(
    Object.entries(options.reads ?? {}).map(([address, text]) => [address, { text, why: null }])
  )
  const connections = new Set<net.Socket>()
  const subscribers = new Set<net.Socket>()
  const dir = await mkdtemp(join(tmpdir(), 'mk-'))
  const socketPath = join(dir, 'c.sock')
  if (Buffer.byteLength(socketPath) > MAX_SOCKET_PATH_BYTES) {
    await rm(dir, { recursive: true, force: true })
    throw new Error(`Fake hc socket path is too long for a Unix socket: ${socketPath}`)
  }
  let server: net.Server | null = null

  function later(socket: net.Socket, ms: number, body: string): void {
    if (ms <= 0) {
      socket.end(body)
      return
    }
    setTimeout(() => {
      if (!socket.destroyed) socket.end(body)
    }, ms)
  }

  const fake: FakeHc = {
    socketPath,
    received: [],
    connectionCount: 0,
    setTerminals(next) {
      terminals = next
    },
    setRead(address, text, why = null) {
      if (text === null) reads.delete(address)
      else reads.set(address, { text, why })
    },
    setListDelay(ms) {
      listDelayMs = ms
    },
    setSubscribeError(error) {
      subscribeError = error
    },
    setSubscribeTrailer(lines) {
      subscribeTrailer = lines
    },
    setReplyError(error) {
      replyError = error
    },
    setReplyDelay(ms) {
      replyDelayMs = ms
    },
    onInput(handler) {
      inputHandler = handler
    },
    pushStatus(address, state, statusMs) {
      const status = state === null ? null : { app: 'claude-code', state }
      fake.pushEvent('status', address, {
        records: {},
        reported: true,
        status,
        status_ms: statusMs ?? null,
      })
    },
    pushEvent(type, address, data = {}) {
      seq += 1
      fake.pushRaw(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'event',
          params: { type, terminal: address, seq, data },
        })
      )
    },
    pushRaw(raw) {
      for (const socket of subscribers) socket.write(`${raw}\n`)
    },
    heartbeat() {
      fake.pushRaw(JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq } }))
    },
    async stop() {
      const closing = server
      server = null
      for (const socket of connections) socket.destroy()
      connections.clear()
      subscribers.clear()
      if (closing) await new Promise<void>((resolve) => closing.close(() => resolve()))
      await rm(dir, { recursive: true, force: true })
    },
    async restart() {
      await fake.stop()
      await listen()
    },
  }

  function respond(socket: net.Socket, id: unknown, method: string, params: unknown): void {
    const args = isObject(params) ? params : {}
    if (method === 'terminal.list') {
      const result = { terminals, hidden_finished: 0, machines: [] }
      later(socket, listDelayMs, line({ id, result }))
    } else if (method === 'events.subscribe') {
      if (subscribeError !== null) {
        socket.end(line(errorBody(id, subscribeError)))
        return
      }
      const answer = () => {
        if (socket.destroyed) return
        subscribers.add(socket)
        const trailer = subscribeTrailer.map((raw) => `${raw}\n`).join('')
        socket.write(`${line({ id, result: { seq, channel: null, terminals } })}${trailer}`)
      }
      const delay = options.subscribeDelayMs ?? 0
      if (delay > 0) setTimeout(answer, delay)
      else answer()
    } else if (method === 'terminal.read') {
      const address = args['terminal']
      const read = typeof address === 'string' ? reads.get(address) : undefined
      if (read === undefined) {
        socket.end(line(errorBody(id, { kind: 'not_found', message: 'no terminal' })))
        return
      }
      const result = {
        text: read.text,
        complete: read.why === null,
        how: read.why === null ? 'history' : 'screen',
        why: read.why,
      }
      socket.end(line({ id, result }))
    } else if (REPLY_METHODS.has(method)) {
      if (replyError !== null) {
        later(socket, replyDelayMs, line(errorBody(id, replyError)))
        return
      }
      inputHandler?.({ method, params })
      turn += 1
      later(socket, replyDelayMs, line({ id, result: { turn, status: 'idle', started: true } }))
    } else {
      socket.end(line(errorBody(id, { kind: 'invalid_params', message: `unsupported ${method}` })))
    }
  }

  function handleConnection(socket: net.Socket): void {
    fake.connectionCount += 1
    connections.add(socket)
    const splitter = new LineSplitter()
    socket.on('data', (chunk) => {
      for (const raw of splitter.push(chunk)) {
        let request: unknown
        try {
          request = JSON.parse(raw)
        } catch {
          socket.end(line(errorBody(null, { kind: 'invalid_params', message: 'invalid JSON' })))
          continue
        }
        if (!isObject(request) || typeof request['method'] !== 'string') continue
        fake.received.push({ method: request['method'], params: request['params'] })
        respond(socket, request['id'], request['method'], request['params'])
      }
    })
    socket.on('error', () => undefined)
    socket.on('close', () => {
      connections.delete(socket)
      subscribers.delete(socket)
    })
  }

  async function listen(): Promise<void> {
    await mkdir(dir, { recursive: true })
    const next = net.createServer(handleConnection)
    await new Promise<void>((resolve, reject) => {
      next.once('error', reject)
      next.listen(socketPath, () => resolve())
    })
    server = next
  }

  await listen()
  return fake
}
