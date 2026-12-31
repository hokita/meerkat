import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { expect, test, type Meerkat } from './fixtures.js'

const MCP_PATH = fileURLToPath(new URL('../scripts/meerkat-mcp', import.meta.url))

async function mcpClient(meerkat: Meerkat): Promise<Client> {
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StdioClientTransport({ command: MCP_PATH, env: meerkat.env }))
  return client
}

test('creates, moves and lists a ticket through the MCP server, live on the page', async ({
  page,
  meerkat,
}) => {
  const client = await mcpClient(meerkat)
  try {
    await page.goto(meerkat.baseURL)
    await expect(page.getByRole('region', { name: /^To do \d+$/ })).toBeVisible()

    const created = await client.callTool({
      name: 'ticket_create',
      arguments: { title: 'Typed tickets', project: 'lynx' },
    })
    expect(created.structuredContent).toMatchObject({
      ticket: { id: 'k1', title: 'Typed tickets', status: 'todo', project: 'lynx' },
    })
    await expect(
      page.getByRole('region', { name: /^To do \d+$/ }).getByText('Typed tickets')
    ).toBeVisible()

    await client.callTool({ name: 'ticket_move', arguments: { id: 'k1', status: 'review' } })
    await expect(
      page.getByRole('region', { name: /^Review \d+$/ }).getByText('Typed tickets')
    ).toBeVisible()

    const listed = await client.callTool({ name: 'ticket_list', arguments: { status: 'review' } })
    expect(listed.structuredContent).toMatchObject({
      tickets: [{ id: 'k1', status: 'review' }],
    })

    await client.callTool({ name: 'ticket_move', arguments: { id: 'k1', status: 'deploying' } })
    await expect(
      page.getByRole('region', { name: /^Deploying \d+$/ }).getByText('Typed tickets')
    ).toBeVisible()
    expect(
      await client.callTool({ name: 'ticket_move', arguments: { id: 'k9', status: 'done' } })
    ).toMatchObject({ isError: true, content: [{ type: 'text', text: 'no ticket k9' }] })
  } finally {
    await client.close()
  }
})
