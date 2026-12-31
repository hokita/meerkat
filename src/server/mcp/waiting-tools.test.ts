import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { afterEach, describe, expect, it } from 'vitest'
import { harness, runCleanups, type Harness } from '../../../test-support/http-harness.js'
import { isRecord } from '../../shared/guards.js'
import { createMeerkatMcpServer } from './tools.js'

afterEach(runCleanups)

async function connect(h: Harness) {
  const server = createMeerkatMcpServer({
    port: h.port,
    readToken: async () => h.token,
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

function numbers(body: unknown): unknown {
  const items = isRecord(body) ? body.items : null
  return Array.isArray(items)
    ? items.map((item: unknown) => (isRecord(item) ? item.n : null))
    : null
}

describe('meerkat MCP waiting tools', () => {
  it('describes the fields and warns against secret values', async () => {
    const h = await harness()
    const { tools } = await (await connect(h)).listTools()

    const create = tools.find((tool) => tool.name === 'waiting_create')

    expect(create?.inputSchema).toMatchObject({
      required: ['title'],
      properties: { options: { type: 'array' }, n: { type: 'integer' } },
    })
    expect(create?.description).toContain('never put secret values')
    expect(tools.find((tool) => tool.name === 'waiting_list')?.annotations).toMatchObject({
      readOnlyHint: true,
    })
  })

  it('creates, updates and closes an item', async () => {
    const h = await harness()
    const client = await connect(h)
    await call(client, 'ticket_create', { title: 'Lanes' })

    const created = await call(client, 'waiting_create', {
      title: 'Pick a host',
      project: 'gecko',
      ticket: 'k1',
      options: ['Cloud Run', 'Fly'],
      recommendation: 'Cloud Run',
    })
    const updated = await call(client, 'waiting_update', { n: 1, impact: 'Deploy waits' })
    const listedTickets = await call(client, 'ticket_list', {})
    const closed = await call(client, 'waiting_close', { n: 1 })

    expect(created.isError).toBeUndefined()
    expect(created.structuredContent).toMatchObject({
      item: { n: 1, title: 'Pick a host', options: ['Cloud Run', 'Fly'], status: 'open' },
    })
    expect(updated.structuredContent).toMatchObject({ item: { n: 1, impact: 'Deploy waits' } })
    expect(listedTickets.structuredContent).toMatchObject({
      tickets: [{ id: 'k1', needsYou: true, waiting: [1] }],
    })
    expect(closed.structuredContent).toMatchObject({ item: { n: 1, status: 'closed' } })
  })

  it('clears a field with null', async () => {
    const h = await harness()
    const client = await connect(h)
    await call(client, 'waiting_create', { title: 'x', impact: 'y' })

    const cleared = await call(client, 'waiting_update', { n: 1, impact: null })

    expect(cleared.structuredContent).toMatchObject({ item: { impact: null } })
  })

  it('lists open items by default and filters by project, ticket and status', async () => {
    const h = await harness()
    const client = await connect(h)
    await call(client, 'ticket_create', { title: 'Lanes' })
    await call(client, 'waiting_create', { title: 'A', project: 'gecko' })
    await call(client, 'waiting_create', { title: 'B', ticket: 'k1' })
    await call(client, 'waiting_create', { title: 'C', project: 'gecko' })
    await call(client, 'waiting_close', { n: 3 })

    const list = async (args: Record<string, unknown>) =>
      numbers((await call(client, 'waiting_list', args)).structuredContent)

    expect(await list({})).toEqual([1, 2])
    expect(await list({ project: 'gecko' })).toEqual([1])
    expect(await list({ ticket: 'k1' })).toEqual([2])
    expect(await list({ status: 'all' })).toEqual([1, 2, 3])
    expect(await list({ status: 'closed', project: 'gecko' })).toEqual([3])
  })

  it("passes on Meerkat's reasons", async () => {
    const h = await harness()
    const client = await connect(h)

    expect(await call(client, 'waiting_close', { n: 9 })).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'no waiting item 9' }],
    })
    expect(await call(client, 'waiting_create', { title: 'x', ticket: 'k5' })).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'no ticket k5' }],
    })
  })
})
