import { readFile, stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { checkReplyRequest, checkTicketRequest } from './guard.js'
import { addressFromSegment, decodeSegment } from './address.js'
import type { HcClient } from './hc/client.js'
import { remoteView } from './projects/remote-view.js'
import type { ProjectsService } from './projects/service.js'
import type { Subscribe } from './changes.js'
import { streamProjects } from './projects-stream.js'
import type { TicketStore } from './tickets/store.js'
import { listTickets, writeTicket, type TicketAnswer } from './tickets/routes.js'
import type { ReplySender } from './hc/reply-sender.js'
import { readPrompt } from './read-prompt.js'
import { createReplyMemory, serveReply, type ReplyDeps } from './reply.js'
import type { Supervisor, SupervisorState } from './supervisor.js'

export interface HttpServerOptions {
  supervisor: Pick<
    Supervisor,
    'current' | 'onChange' | 'card' | 'recordReply' | 'markSent' | 'refreshProgress'
  >
  client: HcClient
  sender: ReplySender
  projects: Pick<ProjectsService, 'view' | 'timeline' | 'deploys'>
  tickets: Pick<TicketStore, 'current' | 'add' | 'update' | 'remove'>
  projectsChanged: Subscribe
  port: number
  token: string
  staticDir: string
  heartbeatMs?: number
  projectsTickMs?: number
  remoteHost?: string
  remoteName?: string
}

export class PortInUseError extends Error {
  constructor(port: number) {
    super(
      `Port ${port} is already in use. Meerkat needs exactly this port; free it and run npm start again.`
    )
    this.name = 'PortInUseError'
  }
}

const DEFAULT_HEARTBEAT_MS = 15000
const DEFAULT_PROJECTS_TICK_MS = 1000
const PROJECTS_EVENTS = '/api/projects/events'
const TICKETS = '/api/tickets'
const TICKET_ROUTE = /^\/api\/tickets\/([^/]+)$/
const BASE64URL = /^[A-Za-z0-9_-]+$/
const TOKEN_META = /<meta name="meerkat-token" content="[^"]*"/
const ACCESS_META = /<meta name="meerkat-access" content="[^"]*"/
const REPLY_ROUTE = /^\/api\/sessions\/([^/]+)\/reply$/
const OUTPUT_ROUTE = /^\/api\/sessions\/([^/]+)\/output$/

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export function isAllowedHost(host: string | undefined, port: number): boolean {
  return host === `localhost:${port}` || host === `127.0.0.1:${port}`
}

function baseHeaders(contentType: string, cacheControl = 'no-store'): http.OutgoingHttpHeaders {
  return {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  }
}

function htmlHeaders(): http.OutgoingHttpHeaders {
  return {
    ...baseHeaders(CONTENT_TYPES['.html'] ?? 'text/html'),
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
  }
}

function pageFor(html: Buffer, token: string | null): Buffer {
  const text = html.toString('utf8')
  if (token === null) {
    return Buffer.from(
      text
        .replace(TOKEN_META, '<meta name="meerkat-token" content=""')
        .replace(ACCESS_META, '<meta name="meerkat-access" content="read-only"')
    )
  }
  if (!BASE64URL.test(token)) throw new Error('token is not base64url')
  return Buffer.from(text.replace(TOKEN_META, `<meta name="meerkat-token" content="${token}"`))
}

function sendText(
  res: http.ServerResponse,
  status: number,
  body: string,
  extra: http.OutgoingHttpHeaders = {}
): void {
  res.writeHead(status, { ...baseHeaders('text/plain; charset=utf-8'), ...extra })
  res.end(body)
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, baseHeaders('application/json; charset=utf-8'))
  res.end(JSON.stringify(body))
}

function serveEvents(
  res: http.ServerResponse,
  supervisor: HttpServerOptions['supervisor'],
  heartbeatMs: number
): void {
  res.writeHead(200, baseHeaders('text/event-stream; charset=utf-8', 'no-cache'))
  const writeState = (state: SupervisorState): void => {
    res.write(`event: board\ndata: ${JSON.stringify(state.board)}\n\n`)
  }
  const initial = supervisor.current()
  res.write('retry: 2000\n')
  res.write(`event: connection\ndata: ${JSON.stringify({ herdr: initial.herdr })}\n\n`)
  writeState(initial)
  let lastHerdr = initial.herdr
  const unsubscribe = supervisor.onChange((state) => {
    if (state.herdr !== lastHerdr) {
      lastHerdr = state.herdr
      res.write(`event: connection\ndata: ${JSON.stringify({ herdr: state.herdr })}\n\n`)
    }
    writeState(state)
  })
  const heartbeat = setInterval(() => res.write(': ping\n\n'), heartbeatMs)
  res.on('close', () => {
    unsubscribe()
    clearInterval(heartbeat)
  })
}

async function serveOutput(
  res: http.ServerResponse,
  encodedId: string,
  opts: HttpServerOptions
): Promise<void> {
  const target = addressFromSegment(encodedId)
  if (target === null) {
    sendJson(res, 400, { error: 'invalid_address' })
    return
  }
  if (opts.supervisor.current().herdr !== 'connected') {
    sendJson(res, 503, { error: 'herdr_unreachable' })
    return
  }
  try {
    const result = await readPrompt(opts, target)
    if (result === 'gone') {
      sendJson(res, 404, { error: 'session_closed' })
      return
    }
    if (result === 'changed') {
      sendJson(res, 409, { error: 'session_changed' })
      return
    }
    sendJson(res, 200, result)
  } catch {
    sendJson(res, 502, { error: 'herdr_error' })
  }
}

async function readFileIfPresent(file: string): Promise<Buffer | null> {
  try {
    if (!(await stat(file)).isFile()) return null
    return await readFile(file)
  } catch {
    return null
  }
}

function looksLikeFile(pathname: string): boolean {
  const last = pathname.split('/').pop() ?? ''
  return last.includes('.')
}

async function serveStatic(
  res: http.ServerResponse,
  pathname: string,
  staticDir: string,
  token: string | null
): Promise<void> {
  const decoded = decodeSegment(pathname)
  if (decoded === null) {
    sendText(res, 400, 'Bad Request')
    return
  }
  const root = path.resolve(staticDir)
  const resolved = path.resolve(root, '.' + decoded)
  const inside = resolved === root || resolved.startsWith(root + path.sep)
  const body = inside && decoded !== '/' ? await readFileIfPresent(resolved) : null
  if (body !== null) {
    const extension = path.extname(resolved).toLowerCase()
    if (extension === '.html') {
      res.writeHead(200, htmlHeaders())
      res.end(resolved === path.join(root, 'index.html') ? pageFor(body, token) : body)
      return
    }
    const type = CONTENT_TYPES[extension] ?? 'application/octet-stream'
    res.writeHead(200, baseHeaders(type))
    res.end(body)
    return
  }
  if (decoded !== '/' && looksLikeFile(decoded)) {
    sendText(res, 404, 'Not Found')
    return
  }
  const index = await readFileIfPresent(path.join(root, 'index.html'))
  if (index === null) {
    sendText(res, 404, 'Not Found')
    return
  }
  res.writeHead(200, htmlHeaders())
  res.end(pageFor(index, token))
}

const GUARD_REFUSALS = {
  forbidden: { status: 403, error: 'forbidden' },
  unsupported_media: { status: 415, error: 'unsupported_media' },
} as const

function sendAnswer(res: http.ServerResponse, answer: TicketAnswer): void {
  if (answer.body === null) {
    res.writeHead(answer.status, baseHeaders('text/plain; charset=utf-8'))
    res.end()
    return
  }
  sendJson(res, answer.status, answer.body)
}

async function serveTicketWrite(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string | null,
  opts: HttpServerOptions
): Promise<void> {
  const guard = checkTicketRequest(req, opts.token, opts.port)
  if (guard !== 'ok') {
    const refusal = GUARD_REFUSALS[guard]
    sendJson(res, refusal.status, { error: refusal.error })
    return
  }
  sendAnswer(res, await writeTicket(opts.tickets, req.method ?? 'GET', id, req))
}

async function postReply(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  segment: string,
  opts: HttpServerOptions,
  deps: ReplyDeps
): Promise<void> {
  const guard = checkReplyRequest(req, opts.token, opts.port)
  if (guard !== 'ok') {
    const refusal = GUARD_REFUSALS[guard]
    sendJson(res, refusal.status, { error: refusal.error })
    return
  }
  const result = await serveReply(deps, req, segment)
  sendJson(res, result.status, result.body)
}

export function createHttpServer(opts: HttpServerOptions): http.Server {
  const heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
  const projectsStream = (res: http.ServerResponse, view: () => unknown): void => {
    res.writeHead(200, baseHeaders('text/event-stream; charset=utf-8', 'no-cache'))
    streamProjects(res, {
      view,
      onChange: opts.projectsChanged,
      tickMs: opts.projectsTickMs ?? DEFAULT_PROJECTS_TICK_MS,
      heartbeatMs,
    })
  }
  const replyDeps: ReplyDeps = {
    supervisor: opts.supervisor,
    read: (address) => readPrompt(opts, address),
    sender: opts.sender,
    memory: createReplyMemory(),
  }

  const { remoteHost, remoteName } = opts
  const remoteHosts = [remoteHost, remoteName]
    .filter((name) => name !== undefined)
    .map((name) => `${name}:${opts.port}`)
  const hostAllowed = (host: string | undefined): boolean =>
    remoteHost === undefined
      ? isAllowedHost(host, opts.port)
      : host !== undefined && remoteHosts.includes(host)

  const readOnlyApis: Partial<Record<string, () => unknown>> = {
    '/api/projects': () => remoteView(opts.projects.view()),
    '/api/timeline': () => opts.projects.timeline(),
    '/api/deploys': () => opts.projects.deploys(),
  }

  async function routeReadOnly(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string
  ): Promise<void> {
    const api = pathname === '/api' || pathname.startsWith('/api/')
    const readOnlyApi = readOnlyApis[pathname]
    const stream = pathname === PROJECTS_EVENTS
    if (api && ((readOnlyApi === undefined && !stream) || req.method !== 'GET')) {
      sendJson(res, 403, { error: 'forbidden' })
    } else if (req.method !== 'GET') {
      sendText(res, 405, 'Method Not Allowed', { Allow: 'GET' })
    } else if (stream) {
      projectsStream(res, () => remoteView(opts.projects.view()))
    } else if (readOnlyApi !== undefined) {
      sendJson(res, 200, readOnlyApi())
    } else {
      await serveStatic(res, pathname, opts.staticDir, null)
    }
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!hostAllowed(req.headers.host)) {
      sendText(res, 421, 'Misdirected Request')
      return
    }
    const pathname = (req.url ?? '/').split('?')[0] ?? '/'
    if (remoteHost !== undefined) {
      await routeReadOnly(req, res, pathname)
      return
    }
    const ticket = TICKET_ROUTE.exec(pathname)
    if (pathname === TICKETS && req.method === 'GET') {
      sendAnswer(res, listTickets(opts.tickets))
      return
    }
    if (pathname === TICKETS || ticket !== null) {
      await serveTicketWrite(req, res, ticket === null ? null : (ticket[1] ?? ''), opts)
      return
    }
    const reply = REPLY_ROUTE.exec(pathname)
    if (reply !== null && req.method === 'POST') {
      await postReply(req, res, reply[1] ?? '', opts, replyDeps)
      return
    }
    if (reply !== null || req.method !== 'GET') {
      sendText(res, 405, 'Method Not Allowed', { Allow: reply === null ? 'GET' : 'POST' })
      return
    }
    if (pathname === '/api/events') {
      serveEvents(res, opts.supervisor, heartbeatMs)
      return
    }
    if (pathname === PROJECTS_EVENTS) {
      projectsStream(res, () => opts.projects.view())
      return
    }
    if (pathname === '/api/projects') {
      sendJson(res, 200, opts.projects.view())
      return
    }
    if (pathname === '/api/timeline') {
      sendJson(res, 200, opts.projects.timeline())
      return
    }
    if (pathname === '/api/deploys') {
      sendJson(res, 200, opts.projects.deploys())
      return
    }
    const output = OUTPUT_ROUTE.exec(pathname)
    if (output !== null) {
      await serveOutput(res, output[1] ?? '', opts)
      return
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }
    await serveStatic(res, pathname, opts.staticDir, opts.token)
  }

  return http.createServer({ requireHostHeader: false }, (req, res) => {
    route(req, res).catch(() => {
      if (res.headersSent) res.destroy()
      else sendText(res, 500, 'Internal Server Error')
    })
  })
}

export function listen(server: http.Server, port: number, host = '127.0.0.1'): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      reject(error.code === 'EADDRINUSE' ? new PortInUseError(port) : error)
    }
    server.once('error', onError)
    server.listen(port, host, () => {
      server.off('error', onError)
      resolve()
    })
  })
}
