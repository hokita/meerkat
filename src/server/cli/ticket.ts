import type { Ticket } from '../../shared/tickets.js'
import {
  createTicketClient,
  TicketClientError,
  type TicketClientDeps,
  type TicketDraft,
} from '../tickets/client.js'

export interface CliDeps extends TicketClientDeps {
  out: (line: string) => void
  err: (line: string) => void
}

type Command =
  | { kind: 'add'; draft: TicketDraft }
  | { kind: 'move'; id: string; status: string }
  | { kind: 'list' }
  | { kind: 'rm'; id: string }

const USAGE = [
  'usage: meerkat ticket add <title> [--project <repo>] [--status <stage>] [--session <worker>] [--link <https url>]',
  '       meerkat ticket move <id> <todo|dev|test|review|done>',
  '       meerkat ticket list',
  '       meerkat ticket rm <id>',
]
const OPTIONS = new Set(['project', 'status', 'session', 'link'])

class UsageError extends Error {}

function addDraft(rest: readonly string[]): TicketDraft {
  const [title, ...options] = rest
  if (title === undefined) throw new UsageError()
  const fields: Record<string, string> = {}
  for (let i = 0; i < options.length; i += 2) {
    const flag = options[i] ?? ''
    const value = options[i + 1]
    const name = flag.replace(/^--/, '')
    if (!flag.startsWith('--') || !OPTIONS.has(name) || value === undefined) throw new UsageError()
    fields[name] = value
  }
  return { ...fields, title }
}

function parseCommand(args: readonly string[]): Command {
  const [group, verb, ...rest] = args
  if (group !== 'ticket') throw new UsageError()
  if (verb === 'add') return { kind: 'add', draft: addDraft(rest) }
  if (verb === 'move' && rest.length === 2) {
    return { kind: 'move', id: rest[0] ?? '', status: rest[1] ?? '' }
  }
  if (verb === 'list' && rest.length === 0) return { kind: 'list' }
  if (verb === 'rm' && rest.length === 1) return { kind: 'rm', id: rest[0] ?? '' }
  throw new UsageError()
}

function listLine({ id, status, project, session, title }: Ticket): string {
  return [id, status, project ?? '-', session ?? '-', title].join('  ')
}

async function run(command: Command, deps: CliDeps): Promise<void> {
  const client = createTicketClient(deps)
  if (command.kind === 'list') {
    for (const ticket of await client.list()) deps.out(listLine(ticket))
    return
  }
  if (command.kind === 'add') {
    deps.out((await client.add(command.draft)).id)
    return
  }
  if (command.kind === 'move') {
    const ticket = await client.move(command.id, command.status)
    deps.out(`${ticket.id} ${ticket.status}`)
    return
  }
  await client.remove(command.id)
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
    if (error instanceof TicketClientError) {
      deps.err(`meerkat: ${error.message}`)
      return 1
    }
    throw error
  }
}
