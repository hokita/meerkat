import { MeerkatClientError, type LocalApiDeps } from '../local-api.js'
import { UsageError } from './flags.js'
import { parseTicketCommand, TICKET_USAGE } from './ticket.js'
import { parseWaitingCommand, WAITING_USAGE } from './waiting.js'

export interface CliDeps extends LocalApiDeps {
  out: (line: string) => void
  err: (line: string) => void
}

export type Job = (deps: CliDeps) => Promise<void>

const GROUPS: Partial<Record<string, (args: readonly string[]) => Job>> = {
  ticket: parseTicketCommand,
  waiting: parseWaitingCommand,
}

function parseCommand(args: readonly string[]): Job {
  const [group, ...rest] = args
  const parse = GROUPS[group ?? '']
  if (parse === undefined) throw new UsageError()
  return parse(rest)
}

export async function runCli(args: readonly string[], deps: CliDeps): Promise<number> {
  try {
    await parseCommand(args)(deps)
    return 0
  } catch (error) {
    if (error instanceof UsageError) {
      ;[...TICKET_USAGE, ...WAITING_USAGE].forEach((line) => deps.err(line))
      return 2
    }
    if (error instanceof MeerkatClientError) {
      deps.err(`meerkat: ${error.message}`)
      return 1
    }
    throw error
  }
}
