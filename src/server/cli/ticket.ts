import { STAGES } from '../../shared/projects.js'
import type { ListedTicket } from '../../shared/tickets.js'
import { createTicketClient, type TicketDraft } from '../tickets/client.js'
import { readFlags, text, UsageError } from './flags.js'
import type { Job } from './run.js'

export const TICKET_USAGE = [
  'usage: meerkat ticket add <title> [--project <repo>] [--status <stage>] [--session <worker>] [--link <https url>]',
  `       meerkat ticket move <id> <${STAGES.join('|')}>`,
  '       meerkat ticket list',
  '       meerkat ticket rm <id>',
]
const ADD_FLAGS = { project: 'text', status: 'text', session: 'text', link: 'text' } as const

function addDraft(rest: readonly string[]): TicketDraft {
  const [title, ...options] = rest
  if (title === undefined) throw new UsageError()
  const flags = readFlags(options, ADD_FLAGS)
  const fields = Object.fromEntries(
    Object.keys(ADD_FLAGS).flatMap((name) => {
      const value = text(flags, name)
      return value === undefined ? [] : [[name, value]]
    })
  )
  return { ...fields, title }
}

function listLine({ id, status, project, session, title, waiting }: ListedTicket): string {
  const needs = waiting.length === 0 ? [] : [`needs you ${waiting.join(', ')}`]
  return [id, status, project ?? '-', session ?? '-', title, ...needs].join('  ')
}

export function parseTicketCommand(args: readonly string[]): Job {
  const [verb, ...rest] = args
  if (verb === 'add') {
    const draft = addDraft(rest)
    return async (deps) => deps.out((await createTicketClient(deps).add(draft)).id)
  }
  const [id, status] = rest
  if (verb === 'move' && id !== undefined && status !== undefined && rest.length === 2) {
    return async (deps) => {
      const ticket = await createTicketClient(deps).move(id, status)
      deps.out(`${ticket.id} ${ticket.status}`)
    }
  }
  if (verb === 'list' && rest.length === 0) {
    return async (deps) => {
      for (const ticket of await createTicketClient(deps).list()) deps.out(listLine(ticket))
    }
  }
  if (verb === 'rm' && id !== undefined && rest.length === 1) {
    return async (deps) => {
      await createTicketClient(deps).remove(id)
      deps.out(`removed ${id}`)
    }
  }
  throw new UsageError()
}
