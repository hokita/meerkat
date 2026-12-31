import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { afterEach, describe, expect, it } from 'vitest'
import { harness, runCleanups, type Harness } from '../../../test-support/http-harness.js'
import { isRecord } from '../../shared/guards.js'
import { createMeerkatMcpServer } from './tools.js'

afterEach(runCleanups)

async function connect(h: Harness | null, token: string | null = h?.token ?? null) {
  const server = createMeerkatMcpServer({
    port: h?.port ?? 1,
    readToken: async () => token,
    tokenPath: '/state/token',
  })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(clientSide)
  return client
}

function call(client: Client, name: string, args: Record<string, unknown>) {
  return client.callTool({ name, arguments: args })
}

function failure(text: string) {
  return { isError: true, content: [{ type: 'text', text }] }
}

describe('meerkat MCP tools', () => {
  it('offers exactly the ticket and waiting tools with typed schemas', async () => {
    const client = await connect(null)

    const { tools } = await client.listTools()

    expect(tools.map((tool) => tool.name)).toEqual([
      'ticket_create',
      'ticket_move',
      'ticket_list',
      'waiting_create',
      'waiting_update',
      'waiting_close',
      'waiting_list',
    ])
    const move = tools.find((tool) => tool.name === 'ticket_move')
    expect(move?.inputSchema).toMatchObject({
      required: ['id', 'status'],
      properties: {
        status: { enum: ['todo', 'dev', 'test', 'review', 'pre-deploy', 'deploying', 'done'] },
      },
    })
    expect(move?.inputSchema.properties?.status).toMatchObject({
      description: expect.stringMatching(
        /review: a review is running.*pre-deploy: finished and reviewed.*deploying: being landed/
      ),
    })
    expect(move?.outputSchema).toMatchObject({ required: ['ticket'] })
    expect(tools.find((tool) => tool.name === 'ticket_list')?.annotations).toMatchObject({
      readOnlyHint: true,
    })
  })

  it('creates a ticket and returns it', async () => {
    const h = await harness()
    const client = await connect(h)

    const created = await call(client, 'ticket_create', {
      title: 'Stage lanes',
      project: 'meerkat',
      session: 't7b',
      link: 'https://claude.ai/artifact/X',
      status: 'dev',
    })

    const ticket = {
      id: 'k1',
      title: 'Stage lanes',
      project: 'meerkat',
      status: 'dev',
      session: 't7b',
      link: 'https://claude.ai/artifact/X',
    }
    expect(created.isError).toBeUndefined()
    expect(created.structuredContent).toMatchObject({ ticket })
    expect(h.tickets.current()).toMatchObject({ tickets: [ticket] })
  })

  it('creates a todo ticket from a title alone', async () => {
    const h = await harness()
    const client = await connect(h)

    const created = await call(client, 'ticket_create', { title: 'Second' })

    expect(created.structuredContent).toMatchObject({
      ticket: { id: 'k1', title: 'Second', status: 'todo', project: null, session: null },
    })
  })

  it('moves a ticket', async () => {
    const h = await harness()
    const client = await connect(h)
    await call(client, 'ticket_create', { title: 'Stage lanes' })

    const moved = await call(client, 'ticket_move', { id: 'k1', status: 'review' })

    expect(moved.structuredContent).toMatchObject({ ticket: { id: 'k1', status: 'review' } })
    expect(h.tickets.current()).toMatchObject({ tickets: [{ id: 'k1', status: 'review' }] })
  })

  it('lists tickets matching every filter given', async () => {
    const h = await harness()
    const client = await connect(h)
    await call(client, 'ticket_create', { title: 'A', project: 'meerkat', session: 't1' })
    await call(client, 'ticket_create', { title: 'B', project: 'meerkat', status: 'dev' })
    await call(client, 'ticket_create', { title: 'C', project: 'aoharu', status: 'dev' })

    const titles = async (args: Record<string, unknown>) => {
      const body = (await call(client, 'ticket_list', args)).structuredContent
      const tickets = isRecord(body) ? body.tickets : null
      return Array.isArray(tickets)
        ? tickets.map((ticket: unknown) => (isRecord(ticket) ? ticket.title : null))
        : null
    }

    expect(await titles({})).toEqual(['A', 'B', 'C'])
    expect(await titles({ project: 'meerkat' })).toEqual(['A', 'B'])
    expect(await titles({ status: 'dev' })).toEqual(['B', 'C'])
    expect(await titles({ project: 'meerkat', status: 'dev' })).toEqual(['B'])
    expect(await titles({ session: 't1' })).toEqual(['A'])
    expect(await titles({ session: 'nobody' })).toEqual([])
  })

  it('says which ticket does not exist', async () => {
    const h = await harness()
    const client = await connect(h)

    expect(await call(client, 'ticket_move', { id: 'k9', status: 'done' })).toMatchObject(
      failure('no ticket k9')
    )
    expect(await call(client, 'ticket_move', { id: 'nope', status: 'done' })).toMatchObject(
      failure('no ticket nope')
    )
  })

  it('refuses a status outside the five stages before calling Meerkat', async () => {
    const client = await connect(null)

    const moved = await call(client, 'ticket_move', { id: 'k1', status: 'shipping' })

    expect(moved.isError).toBe(true)
    expect(JSON.stringify(moved.content)).toContain('status')
    expect(JSON.stringify(moved.content)).not.toContain('not running')
  })

  it("passes on Meerkat's reason for a bad field", async () => {
    const h = await harness()
    const client = await connect(h)

    expect(
      await call(client, 'ticket_create', { title: 'x', link: 'http://example.com' })
    ).toMatchObject(failure('link must be an https URL'))
  })

  it('explains a stopped Meerkat, a missing token and a refused token', async () => {
    const h = await harness()

    expect(await call(await connect(null), 'ticket_list', {})).toMatchObject(
      failure('Meerkat is not running on localhost:1')
    )
    expect(await call(await connect(h, null), 'ticket_create', { title: 'x' })).toMatchObject(
      failure('no token at /state/token; start Meerkat first')
    )
    const refused = await call(await connect(h, 'wrong-token'), 'ticket_create', { title: 'x' })
    expect(refused).toMatchObject(failure('Meerkat refused the token; restart Meerkat'))
    expect(JSON.stringify(refused)).not.toContain(h.token)
  })
})
