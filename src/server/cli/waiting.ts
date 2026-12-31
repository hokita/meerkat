import type { WaitingChange, WaitingItem } from '../../shared/waiting.js'
import { createWaitingClient, type WaitingDraft } from '../waiting/client.js'
import { list, readFlags, text, UsageError, wholeNumber, type Flags } from './flags.js'
import type { Job } from './run.js'

const FIELD_FLAGS =
  '[--project <repo>] [--ticket <id>] [--option <text>]... [--no-options] [--recommendation <text>] [--impact <text>] [--detail <text>] [--link <https url>]'

export const WAITING_USAGE = [
  `       meerkat waiting add <title> ${FIELD_FLAGS} [--since <yyyy-mm-dd>] [--n <number>]`,
  `       meerkat waiting update <number> ${FIELD_FLAGS}`,
  '       meerkat waiting close <number>',
  '       meerkat waiting list [--all]',
  '       meerkat waiting next <number>',
  '       an empty value clears a field; never put secret values, tokens or passwords in an item',
]

const TEXT_FIELDS = ['project', 'ticket', 'recommendation', 'impact', 'detail', 'link'] as const
const FIELD_SPEC = {
  ...Object.fromEntries(TEXT_FIELDS.map((name) => [name, 'text'])),
  option: 'list',
  'no-options': 'switch',
} as const
const ADD_SPEC = { ...FIELD_SPEC, since: 'text', n: 'text' } as const

function emptyAsNull(value: string): string | null {
  return value === '' ? null : value
}

function options(flags: Flags): { options?: string[] } {
  const given = list(flags, 'option')
  if (given !== undefined && flags['no-options'] === true) throw new UsageError()
  if (given !== undefined) return { options: given }
  return flags['no-options'] === true ? { options: [] } : {}
}

function fieldChange(flags: Flags): WaitingChange {
  const texts = Object.fromEntries(
    TEXT_FIELDS.flatMap((name) => {
      const value = text(flags, name)
      return value === undefined ? [] : [[name, emptyAsNull(value)]]
    })
  )
  return { ...texts, ...options(flags) }
}

function addDraft(rest: readonly string[]): WaitingDraft {
  const [title, ...args] = rest
  if (title === undefined) throw new UsageError()
  const flags = readFlags(args, ADD_SPEC)
  const since = text(flags, 'since')
  const n = text(flags, 'n')
  return {
    ...fieldChange(flags),
    title,
    ...(since === undefined ? {} : { since }),
    ...(n === undefined ? {} : { n: wholeNumber(n) }),
  }
}

function updateChange(args: readonly string[]): WaitingChange {
  const change = fieldChange(readFlags(args, FIELD_SPEC))
  if (Object.keys(change).length === 0) throw new UsageError()
  return change
}

function listLine({ n, project, ticket, title, status }: WaitingItem): string {
  const closed = status === 'closed' ? ['(closed)'] : []
  return [String(n), project ?? '-', ticket ?? '-', title, ...closed].join('  ')
}

export function parseWaitingCommand(args: readonly string[]): Job {
  const [verb, ...rest] = args
  if (verb === 'add') {
    const draft = addDraft(rest)
    return async (deps) => deps.out(String((await createWaitingClient(deps).add(draft)).n))
  }
  if (verb === 'list') {
    const flags = readFlags(rest, { all: 'switch' })
    return async (deps) => {
      const items = await createWaitingClient(deps).list(flags.all === true ? 'all' : 'open')
      for (const item of items) deps.out(listLine(item))
    }
  }
  const [number, ...more] = rest
  const n = wholeNumber(number)
  if (verb === 'update') {
    const change = updateChange(more)
    return async (deps) =>
      deps.out(`${(await createWaitingClient(deps).update(n, change)).n} updated`)
  }
  if (more.length > 0) throw new UsageError()
  if (verb === 'close') {
    return async (deps) => {
      const item = await createWaitingClient(deps).update(n, { status: 'closed' })
      deps.out(`${item.n} closed`)
    }
  }
  if (verb === 'next') {
    return async (deps) => deps.out(`next ${await createWaitingClient(deps).moveNext(n)}`)
  }
  throw new UsageError()
}
