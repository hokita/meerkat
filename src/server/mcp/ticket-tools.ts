import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { STAGES } from '../../shared/projects.js'
import type { Ticket } from '../../shared/tickets.js'
import type { LocalApiDeps } from '../local-api.js'
import { createTicketClient } from '../tickets/client.js'
import { answer } from './answer.js'

const TITLE_MAX = 200

const stage = z.enum(STAGES)
const LANE_MEANINGS =
  'review: a review is running now; pre-deploy: finished and reviewed, waiting for its turn in the one-at-a-time landing order; deploying: being landed now (merge to main, CI, deploy)'
const ticket = z.object({
  id: z.string(),
  title: z.string(),
  project: z.string().nullable(),
  status: stage,
  session: z.string().nullable(),
  link: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
const oneTicket = z.object({ ticket })
const ticketList = z.object({
  tickets: z.array(ticket.extend({ needsYou: z.boolean(), waiting: z.array(z.number().int()) })),
})

const createInput = z.object({
  title: z.string().min(1).max(TITLE_MAX).describe('What the work is, up to 200 characters'),
  project: z.string().optional().describe('Repository name, e.g. meerkat'),
  status: stage.optional().describe(`Lane to start in; todo when left out. ${LANE_MEANINGS}`),
  session: z.string().optional().describe('Herdr worker name or address doing the work'),
  link: z.string().optional().describe('https link to the plan, PR or artifact'),
})
const moveInput = z.object({
  id: z.string().describe('Ticket id, e.g. k12'),
  status: stage.describe(`Lane to move the ticket to. ${LANE_MEANINGS}`),
})
const listInput = z.object({
  project: z.string().optional().describe('Only tickets of this repository'),
  status: stage.optional().describe('Only tickets in this lane'),
  session: z.string().optional().describe('Only tickets naming this worker'),
})
type ListFilter = z.infer<typeof listInput>

function matches(filter: ListFilter, candidate: Ticket): boolean {
  return (
    (filter.project === undefined || candidate.project === filter.project) &&
    (filter.status === undefined || candidate.status === filter.status) &&
    (filter.session === undefined || candidate.session === filter.session)
  )
}

export function registerTicketTools(server: McpServer, deps: LocalApiDeps): void {
  const client = createTicketClient(deps)
  server.registerTool(
    'ticket_create',
    {
      title: 'Create ticket',
      description: 'Add a ticket to the Meerkat board and return it with its new id.',
      inputSchema: createInput,
      outputSchema: oneTicket,
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (draft) => answer(async () => ({ ticket: await client.add(draft) }))
  )
  server.registerTool(
    'ticket_move',
    {
      title: 'Move ticket',
      description: 'Move a ticket to another lane of the Meerkat board and return it.',
      inputSchema: moveInput,
      outputSchema: oneTicket,
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, status }) => answer(async () => ({ ticket: await client.move(id, status) }))
  )
  server.registerTool(
    'ticket_list',
    {
      title: 'List tickets',
      description: 'List Meerkat tickets; every filter given must match exactly.',
      inputSchema: listInput,
      outputSchema: ticketList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (filter) =>
      answer(async () => ({
        tickets: (await client.list()).filter((candidate) => matches(filter, candidate)),
      }))
  )
}
