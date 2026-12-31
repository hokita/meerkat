import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { WAITING_STATUSES, type WaitingItem } from '../../shared/waiting.js'
import type { LocalApiDeps } from '../local-api.js'
import { createWaitingClient } from '../waiting/client.js'
import { answer } from './answer.js'

const NO_SECRETS =
  'Name secret slots or URLs only; never put secret values, tokens or passwords here.'
const status = z.enum(WAITING_STATUSES)
const item = z.object({
  n: z.number().int(),
  title: z.string(),
  project: z.string().nullable(),
  options: z.array(z.string()).nullable(),
  recommendation: z.string().nullable(),
  impact: z.string().nullable(),
  detail: z.string().nullable(),
  ticket: z.string().nullable(),
  link: z.string().nullable(),
  since: z.string(),
  status,
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
const oneItem = z.object({ item })
const itemList = z.object({ items: z.array(item) })
const number = z.number().int().min(1).describe('The waiting item number used in chat, e.g. 52')

const editable = {
  project: z.string().describe('Repository name, e.g. gecko'),
  ticket: z.string().describe('Ticket id it belongs to, e.g. k12'),
  options: z
    .array(z.string().min(1).max(200))
    .max(6)
    .describe('Choices to pick from; an empty list means one action to do, no choice'),
  recommendation: z.string().max(500).describe('What you advise and why'),
  impact: z.string().max(500).describe('What waits or breaks until answered'),
  detail: z.string().max(2000).describe('Steps the user follows'),
  link: z.string().describe('https link to the plan, PR or artifact'),
}
const title = z.string().min(1).max(300).describe('What is being decided or done')
const createInput = z
  .object(editable)
  .partial()
  .extend({
    title,
    since: z
      .string()
      .optional()
      .describe('Date it started waiting, yyyy-mm-dd; today when left out'),
    n: number
      .optional()
      .describe('Only to migrate an existing number; must be the next free one or above'),
  })
const clearable = <T extends z.ZodType>(schema: T) => schema.nullable().optional()
const updateInput = z.object({
  n: number,
  title: title.optional(),
  project: clearable(editable.project),
  ticket: clearable(editable.ticket),
  options: clearable(editable.options),
  recommendation: clearable(editable.recommendation),
  impact: clearable(editable.impact),
  detail: clearable(editable.detail),
  link: clearable(editable.link),
})
const listInput = z.object({
  status: z
    .enum([...WAITING_STATUSES, 'all'])
    .optional()
    .describe('open when left out'),
  project: z.string().optional().describe('Only items of this repository'),
  ticket: z.string().optional().describe('Only items of this ticket'),
})
type ListFilter = z.infer<typeof listInput>

function matches(filter: ListFilter, candidate: WaitingItem): boolean {
  return (
    (filter.project === undefined || candidate.project === filter.project) &&
    (filter.ticket === undefined || candidate.ticket === filter.ticket)
  )
}

export function registerWaitingTools(server: McpServer, deps: LocalApiDeps): void {
  const client = createWaitingClient(deps)
  server.registerTool(
    'waiting_create',
    {
      title: 'Create waiting item',
      description: `Add an item to the user's waiting list on the Meerkat board; Meerkat gives it the next number. ${NO_SECRETS}`,
      inputSchema: createInput,
      outputSchema: oneItem,
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (draft) => answer(async () => ({ item: await client.add(draft) }))
  )
  server.registerTool(
    'waiting_update',
    {
      title: 'Update waiting item',
      description: `Change fields of a waiting item; null clears a field. ${NO_SECRETS}`,
      inputSchema: updateInput,
      outputSchema: oneItem,
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ n, ...change }) => answer(async () => ({ item: await client.update(n, change) }))
  )
  server.registerTool(
    'waiting_close',
    {
      title: 'Close waiting item',
      description: 'Mark a waiting item answered; it leaves the board and keeps its number.',
      inputSchema: z.object({ n: number }),
      outputSchema: oneItem,
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ n }) => answer(async () => ({ item: await client.update(n, { status: 'closed' }) }))
  )
  server.registerTool(
    'waiting_list',
    {
      title: 'List waiting items',
      description: 'List waiting items by number, open ones unless status says otherwise.',
      inputSchema: listInput,
      outputSchema: itemList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (filter) =>
      answer(async () => ({
        items: (await client.list(filter.status ?? 'open')).filter((each) => matches(filter, each)),
      }))
  )
}
