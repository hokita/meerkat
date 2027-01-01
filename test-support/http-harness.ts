import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProjectsView } from '../src/shared/projects.js'
import type { DeploysView } from '../src/shared/deploys.js'
import type { TimelineView } from '../src/shared/timeline.js'
import type { BoardView, Card } from '../src/shared/types.js'
import { createToken } from '../src/server/guard.js'
import { createHcClient } from '../src/server/hc/client.js'
import { createReplySender } from '../src/server/hc/reply-sender.js'
import { createHttpServer } from '../src/server/http.js'
import type { SupervisorState } from '../src/server/supervisor.js'
import { anyOf } from '../src/server/changes.js'
import { createTicketStore, type TicketStore } from '../src/server/tickets/store.js'
import { createWaitingStore, type WaitingStore } from '../src/server/waiting/store.js'
import { startFakeHc, type FakeHc } from './fake-hc.js'

const cleanups: (() => Promise<void>)[] = []

export function addCleanup(cleanup: () => Promise<void>): void {
  cleanups.push(cleanup)
}

export async function runCleanups(): Promise<void> {
  while (cleanups.length > 0) await cleanups.pop()?.()
}

export const emptyBoard: BoardView = { waiting: [], done: [], working: [], idle: [] }

export function boardWith(address: string): BoardView {
  return {
    waiting: [
      {
        address,
        where: 'repo / 1',
        name: null,
        repo: 'repo',
        title: null,
        status: 'blocked',
        since: 1,
        sinceIsLowerBound: false,
        progress: null,
        agent: 'claude-code',
        statusEpoch: 0,
        lastReply: null,
        question: null,
      },
    ],
    done: [],
    working: [],
    idle: [],
  }
}

interface Stub {
  state: SupervisorState
  listeners: Set<(state: SupervisorState) => void>
  current(): SupervisorState
  card(address: string): Card | undefined
  onChange(listener: (state: SupervisorState) => void): () => void
  emit(state: SupervisorState): void
  replies: Array<[string, string]>
  refreshed: string[]
  recordReply(address: string, summary: string): void
  markSent(address: string): void
  refreshProgress(address: string): void
}

function stubSupervisor(state: SupervisorState): Stub {
  const stub: Stub = {
    state,
    listeners: new Set(),
    current: () => stub.state,
    card: (address) => {
      const found = [
        ...stub.state.board.waiting,
        ...stub.state.board.done,
        ...stub.state.board.working,
        ...stub.state.board.idle,
      ]
      return found.find((card) => card.address === address)
    },
    onChange(listener) {
      stub.listeners.add(listener)
      return () => {
        stub.listeners.delete(listener)
      }
    },
    emit(next) {
      stub.state = next
      for (const listener of [...stub.listeners]) listener(next)
    },
    replies: [],
    refreshed: [],
    recordReply(address, summary) {
      stub.replies.push([address, summary])
    },
    markSent(address) {
      const bump = (cards: Card[]) =>
        cards.map((card) =>
          card.address === address ? { ...card, statusEpoch: card.statusEpoch + 1 } : card
        )
      const { board } = stub.state
      stub.state = {
        ...stub.state,
        board: {
          waiting: bump(board.waiting),
          done: bump(board.done),
          working: bump(board.working),
          idle: bump(board.idle),
        },
      }
    },
    refreshProgress(address) {
      stub.refreshed.push(address)
    },
  }
  return stub
}

export interface Harness {
  port: number
  fake: FakeHc
  stub: Stub
  staticParent: string
  token: string
  tickets: TicketStore
  waiting: WaitingStore
}

const emptyProjects: ProjectsView = {
  waiting: [],
  cards: [],
  projects: [],
  hidden: [],
  herdr: 'connected',
  sources: [],
}

const emptyTimeline: TimelineView = { since: '2026-11-30T00:00:00.000Z', lanes: [], sources: [] }
const emptyDeploys: DeploysView = { deploys: [], sources: [] }

export async function harness(
  opts: {
    state?: SupervisorState
    heartbeatMs?: number
    projects?: ProjectsView | (() => ProjectsView)
    projectsTickMs?: number
    timeline?: TimelineView
    deploys?: DeploysView
    remoteHost?: string
    remoteName?: string
  } = {}
): Promise<Harness> {
  const fake = await startFakeHc({
    terminals: [],
    reads: { t11: 'hello \u001b[31mred\u001b[0m world' },
  })
  const staticParent = await mkdtemp(join(tmpdir(), 'mk-static-'))
  const staticDir = join(staticParent, 'public')
  await mkdir(join(staticDir, 'assets'), { recursive: true })
  await writeFile(
    join(staticDir, 'index.html'),
    '<!doctype html><meta name="meerkat-token" content=""><meta name="meerkat-access" content="full"><title>m</title>'
  )
  await writeFile(join(staticDir, 'assets', 'a.js'), 'export {}')
  await writeFile(join(staticParent, 'package.json'), '{"secret":true}')
  const tickets = createTicketStore({
    path: join(staticParent, 'state', 'tickets.json'),
    now: () => Date.parse('2026-12-31T00:00:00Z'),
  })
  await tickets.load()
  const waiting = createWaitingStore({
    path: join(staticParent, 'state', 'waiting-items.json'),
    now: () => Date.parse('2026-12-31T00:00:00Z'),
  })
  await waiting.load()
  const { projects } = opts
  const view = typeof projects === 'function' ? projects : () => projects ?? emptyProjects
  const stub = stubSupervisor(opts.state ?? { herdr: 'connected', board: emptyBoard, workers: [] })
  const probe = http.createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()))
  const port = (probe.address() as AddressInfo).port
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  const token = createToken()
  const real = createHttpServer({
    supervisor: stub,
    client: createHcClient({ socketPath: fake.socketPath, timeoutMs: 500 }),
    sender: createReplySender({ socketPath: fake.socketPath, timeoutMs: 500 }),
    projects: {
      view,
      timeline: () => opts.timeline ?? emptyTimeline,
      deploys: () => opts.deploys ?? emptyDeploys,
    },
    tickets,
    waiting,
    projectsChanged: anyOf(
      (listener) => stub.onChange(listener),
      tickets.onChange,
      waiting.onChange
    ),
    port,
    token,
    staticDir,
    heartbeatMs: opts.heartbeatMs,
    projectsTickMs: opts.projectsTickMs,
    remoteHost: opts.remoteHost,
    remoteName: opts.remoteName,
  })
  await new Promise<void>((resolve) => real.listen(port, '127.0.0.1', () => resolve()))
  cleanups.push(async () => {
    real.closeAllConnections()
    await new Promise<void>((resolve) => real.close(() => resolve()))
    await fake.stop()
    await rm(staticParent, { recursive: true, force: true })
  })
  return { port, fake, stub, staticParent, token, tickets, waiting }
}

export interface Reply {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
}

export function get(
  h: Harness,
  path: string,
  opts: {
    method?: string
    host?: string | null
    headers?: http.OutgoingHttpHeaders
    body?: string
  } = {}
): Promise<Reply> {
  const headers: http.OutgoingHttpHeaders = { ...opts.headers }
  if (opts.host !== null) headers['Host'] = opts.host ?? `localhost:${h.port}`
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: h.port, path, method: opts.method ?? 'GET', headers },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        )
      }
    )
    req.on('error', reject)
    req.end(opts.body)
  })
}

export interface Stream {
  res: http.IncomingMessage
  text(): string
  until(fragment: string): Promise<string>
  close(): void
}

export function openStream(
  h: Harness,
  path = '/api/events',
  host = `localhost:${h.port}`
): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: h.port, path, headers: { Host: host } },
      (res) => {
        let buffer = ''
        const waiters: { fragment: string; resolve: (text: string) => void }[] = []
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          buffer += chunk
          for (const waiter of [...waiters]) {
            if (buffer.includes(waiter.fragment)) {
              waiters.splice(waiters.indexOf(waiter), 1)
              waiter.resolve(buffer)
            }
          }
        })
        const stream: Stream = {
          res,
          text: () => buffer,
          until(fragment) {
            if (buffer.includes(fragment)) return Promise.resolve(buffer)
            return new Promise((done) => waiters.push({ fragment, resolve: done }))
          },
          close() {
            req.destroy()
          },
        }
        cleanups.push(async () => stream.close())
        resolve(stream)
      }
    )
    req.on('error', reject)
    req.end()
  })
}

export function outputHarness(address: string, status: 'blocked' | 'working' | 'idle' = 'blocked') {
  const board = boardWith(address)
  const card = board.waiting[0] as Card
  return harness({
    state: {
      herdr: 'connected',
      board: { waiting: [], done: [], working: [], idle: [{ ...card, status }] },
      workers: [],
    },
  })
}

export function screen(name: string): string {
  return readFileSync(new URL(`./screens/${name}`, import.meta.url), 'utf8')
}

export function replyHeaders(h: Harness): http.OutgoingHttpHeaders {
  return {
    Origin: `http://localhost:${h.port}`,
    'X-Meerkat-Token': h.token,
    'Content-Type': 'application/json',
  }
}

export function post(h: Harness, address: string, body: unknown, headers = replyHeaders(h)) {
  return get(h, `/api/sessions/${address}/reply`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

export function rawRequest(h: Harness, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(h.port, '127.0.0.1', () => socket.write(request))
    let data = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      data += chunk
    })
    socket.on('end', () => resolve(data))
    socket.on('error', reject)
  })
}

export function sends(h: Harness): string[] {
  return h.fake.received.map((r) => r.method).filter((method) => method !== 'terminal.read')
}
