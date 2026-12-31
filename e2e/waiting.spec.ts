import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import type { Locator, Page } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'

const MCP_PATH = fileURLToPath(new URL('../scripts/meerkat-mcp', import.meta.url))
const SECTION = /^Waiting for your reply \d+$/

function section(page: Page): Locator {
  return page.getByRole('region', { name: SECTION })
}

async function mcpClient(meerkat: Meerkat): Promise<Client> {
  const client = new Client({ name: 'e2e', version: '1' })
  await client.connect(new StdioClientTransport({ command: MCP_PATH, env: meerkat.env }))
  return client
}

test('adds, updates and closes a waiting item from the CLI, live on the page', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.baseURL)
  await expect(section(page)).toContainText('Nothing is waiting for your reply.')

  const added = await meerkat.cli([
    'waiting',
    'add',
    'Pick a map style',
    '--project',
    'lynx',
    '--option',
    'Satellite',
    '--option',
    'Plain',
    '--n',
    '30',
  ])
  expect(added).toEqual({ code: 0, stdout: '30\n', stderr: '' })
  const card = page.locator('#waiting-30')
  await expect(card).toContainText('Pick a map style')
  await expect(card.getByRole('listitem')).toHaveText(['Satellite', 'Plain'])
  await expect(card).toContainText('Not recorded')

  await meerkat.cli(['waiting', 'update', '30', '--recommendation', 'Plain: loads fast'])
  await expect(card).toContainText('Plain: loads fast')

  expect(await meerkat.cli(['waiting', 'list'])).toMatchObject({
    code: 0,
    stdout: '30  lynx  -  Pick a map style\n',
  })
  await meerkat.cli(['waiting', 'close', '30'])
  await expect(card).toHaveCount(0)
  await expect(section(page)).toContainText('Nothing is waiting for your reply.')
})

test('puts a needs-you pill on the ticket of an item made through MCP and jumps to the item', async ({
  page,
  meerkat,
}) => {
  const client = await mcpClient(meerkat)
  try {
    await page.goto(meerkat.baseURL)
    await client.callTool({ name: 'ticket_create', arguments: { title: 'Map', project: 'lynx' } })
    const created = await client.callTool({
      name: 'waiting_create',
      arguments: { title: 'Pick a map style', ticket: 'k1', options: [] },
    })
    expect(created.structuredContent).toMatchObject({ item: { n: 1, project: null } })

    const pill = page.getByRole('link', { name: 'needs you 1' })
    await expect(pill).toBeVisible()
    await expect(page.locator('#waiting-1')).toContainText('lynx')
    await expect(page.locator('#waiting-1')).toContainText('None: one action to do')
    await pill.click()
    await expect(page).toHaveURL(/#waiting-1$/)

    await client.callTool({ name: 'waiting_close', arguments: { n: 1 } })
    await expect(pill).toHaveCount(0)
  } finally {
    await client.close()
  }
})

test('fits a waiting card with long steps inside a phone screen', async ({ page, meerkat }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await meerkat.cli([
    'waiting',
    'add',
    'Add the SwitchBot token and secret key',
    '--project',
    'lynx',
    '--no-options',
    '--impact',
    'Plug tools wait',
    '--detail',
    'Add each at https://console.cloud.google.com/security/secret-manager/secret/switchbot-token/versions?project=gecko-913c02',
  ])
  await page.goto(meerkat.baseURL)

  const card = page.locator('#waiting-1')
  await card.getByText('Steps').click()
  const steps = card.getByText(/switchbot-token/)
  await expect(steps).toBeVisible()
  const cardBox = await card.boundingBox()
  const stepsBox = await steps.boundingBox()
  if (cardBox === null || stepsBox === null) throw new Error('card is not laid out')
  expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(390)
  expect(stepsBox.x + stepsBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
})
