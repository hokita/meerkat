import { isRecord } from '../../shared/guards.js'

export interface CliDeps {
  port: number
  readToken: () => Promise<string | null>
  tokenPath: string
  out: (line: string) => void
  err: (line: string) => void
}

type Command =
  | { kind: 'add'; fields: Record<string, string> }
  | { kind: 'move'; id: string; status: string }
  | { kind: 'list' }
  | { kind: 'rm'; id: string }

interface Answer {
  status: number
  body: unknown
}

const USAGE = [
  'usage: meerkat ticket add <title> [--project <repo>] [--status <stage>] [--session <worker>] [--link <https url>]',
  '       meerkat ticket move <id> <todo|dev|test|review|done>',
  '       meerkat ticket list',
  '       meerkat ticket rm <id>',
]
const OPTIONS = new Set(['project', 'status', 'session', 'link'])

class UsageError extends Error {}
class CliError extends Error {}

function addFields(rest: readonly string[]): Record<string, string> {
  const [title, ...options] = rest
  if (title === undefined) throw new UsageError()
  const fields: Record<string, string> = { title }
  for (let i = 0; i < options.length; i += 2) {
    const flag = options[i] ?? ''
    const value = options[i + 1]
    const name = flag.replace(/^--/, '')
    if (!flag.startsWith('--') || !OPTIONS.has(name) || value === undefined) throw new UsageError()
    fields[name] = value
  }
  return fields
}

function parseCommand(args: readonly string[]): Command {
  const [group, verb, ...rest] = args
  if (group !== 'ticket') throw new UsageError()
  if (verb === 'add') return { kind: 'add', fields: addFields(rest) }
  if (verb === 'move' && rest.length === 2) {
    return { kind: 'move', id: rest[0] ?? '', status: rest[1] ?? '' }
  }
  if (verb === 'list' && rest.length === 0) return { kind: 'list' }
  if (verb === 'rm' && rest.length === 1) return { kind: 'rm', id: rest[0] ?? '' }
  throw new UsageError()
}

async function request(
  deps: CliDeps,
  method: string,
  path: string,
  body?: unknown
): Promise<Answer> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    const token = await deps.readToken()
    if (token === null) throw new CliError(`no token at ${deps.tokenPath}; start Meerkat first`)
    headers['Content-Type'] = 'application/json'
    headers['X-Meerkat-Token'] = token
  }
  let response: Response
  try {
    response = await fetch(`http://localhost:${deps.port}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new CliError(`Meerkat is not running on localhost:${deps.port}`)
  }
  const text = await response.text()
  return { status: response.status, body: text === '' ? null : JSON.parse(text) }
}

function refusal(answer: Answer, id: string | null): CliError {
  if (answer.status === 404 && id !== null) return new CliError(`no ticket ${id}`)
  if (answer.status === 503) return new CliError('the tickets file is broken; fix it and retry')
  if (answer.status === 403) return new CliError('Meerkat refused the token; restart Meerkat')
  const { body } = answer
  const message = isRecord(body) && typeof body.message === 'string' ? body.message : null
  return new CliError(message ?? `Meerkat answered ${answer.status}`)
}

function ticketOf(answer: Answer): Record<string, unknown> {
  const { body } = answer
  if (!isRecord(body) || !isRecord(body.ticket)) throw new CliError('Meerkat sent no ticket')
  return body.ticket
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '-'
}

function listLine(ticket: unknown): string {
  if (!isRecord(ticket)) return '-'
  const { id, status, project, session, title } = ticket
  return [id, status, project, session, title].map(text).join('  ')
}

async function run(command: Command, deps: CliDeps): Promise<void> {
  if (command.kind === 'list') {
    const answer = await request(deps, 'GET', '/api/tickets')
    if (answer.status !== 200 || !isRecord(answer.body) || !Array.isArray(answer.body.tickets)) {
      throw refusal(answer, null)
    }
    for (const ticket of answer.body.tickets) deps.out(listLine(ticket))
    return
  }
  if (command.kind === 'add') {
    const answer = await request(deps, 'POST', '/api/tickets', command.fields)
    if (answer.status !== 201) throw refusal(answer, null)
    deps.out(text(ticketOf(answer).id))
    return
  }
  const path = `/api/tickets/${encodeURIComponent(command.id)}`
  if (command.kind === 'move') {
    const answer = await request(deps, 'PATCH', path, { status: command.status })
    if (answer.status !== 200) throw refusal(answer, command.id)
    const ticket = ticketOf(answer)
    deps.out(`${text(ticket.id)} ${text(ticket.status)}`)
    return
  }
  const answer = await request(deps, 'DELETE', path)
  if (answer.status !== 204) throw refusal(answer, command.id)
  deps.out(`removed ${command.id}`)
}

export async function runCli(args: readonly string[], deps: CliDeps): Promise<number> {
  try {
    await run(parseCommand(args), deps)
    return 0
  } catch (error) {
    if (error instanceof UsageError) {
      USAGE.forEach((line) => deps.err(line))
      return 2
    }
    if (error instanceof CliError) {
      deps.err(`meerkat: ${error.message}`)
      return 1
    }
    throw error
  }
}
