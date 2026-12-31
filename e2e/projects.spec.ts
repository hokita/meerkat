import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'
import { fakeTerminal } from '../test-support/fake-hc.js'

const TASKS = [
  '| Date | Agent name | Repo | Workspace | Task | Status | Result |',
  '|---|---|---|---|---|---|---|',
  '| 2026-12-20 | t3 | lynx | lynx-search | Add search | running | https://github.com/hokita/lynx/pull/7 |',
  '| 2026-12-21 | t8 | heron | heron-plan | Plan the heron map | waiting for user | plan https://claude.ai/artifact/HeronPlan |',
  '',
].join('\n')

const WAITING = JSON.stringify({
  items: [
    {
      n: 12,
      text: 'Pick a map style',
      repo: 'heron',
      task: 'heron-plan',
      plan: 'https://claude.ai/artifact/HeronPlan',
    },
  ],
})

const GITHUB = JSON.stringify({
  data: {
    viewer: {
      repositories: {
        nodes: [
          {
            name: 'lynx',
            nameWithOwner: 'hokita/lynx',
            pushedAt: '2026-12-21T00:00:00Z',
            isArchived: false,
            pullRequests: {
              nodes: [
                {
                  url: 'https://github.com/hokita/lynx/pull/7',
                  number: 7,
                  title: 'Add search',
                  state: 'OPEN',
                  isDraft: false,
                  mergedAt: null,
                  commits: {
                    nodes: [
                      {
                        commit: {
                          oid: 'a1',
                          committedDate: '2026-12-21T00:00:00Z',
                          statusCheckRollup: { state: 'SUCCESS' },
                        },
                      },
                    ],
                  },
                  reviews: { nodes: [] },
                  reactions: { nodes: [] },
                  mergeCommit: null,
                },
              ],
            },
          },
        ],
      },
    },
  },
})

const WORKER = fakeTerminal({
  address: 't3',
  name: 'lynx-search',
  title: 'Add search',
  cwd: '/Users/u/ghq/github.com/hokita/lynx',
  status: { app: 'claude-code', state: 'working' },
  foreground: null,
})

test.use({
  initialCore: { terminals: [WORKER] },
  orchFiles: { 'TASKS.md': TASKS, 'WAITING.json': WAITING },
  githubBody: GITHUB,
})

async function githubRead(request: APIRequestContext, meerkat: Meerkat): Promise<void> {
  await expect
    .poll(async () => {
      const response = await request.get(`${meerkat.baseURL}/api/projects`)
      const body: unknown = await response.json()
      return JSON.stringify(body).includes('"source":"github","state":"ok"')
    })
    .toBe(true)
}

function lane(page: Page, name: RegExp): Locator {
  return page.getByRole('region', { name })
}

const TODO = /^To do \d+$/
const WAITING_SECTION = /^Waiting for your reply \d+$/
const DEV = /^In development \d+$/
const TEST = /^Test \d+$/
const REVIEW = /^Review \d+$/
const DONE = /^Done \d+$/

async function markPage(page: Page): Promise<void> {
  await page.evaluate('window.meerkatNoReload = true')
}

async function stillSamePage(page: Page): Promise<void> {
  expect(await page.evaluate('window.meerkatNoReload === true')).toBe(true)
}

test('opens on the waiting section and five stage lanes with only workers in scope, not tasks or pull requests', async ({
  page,
  request,
  meerkat,
}) => {
  await githubRead(request, meerkat)
  await page.goto(meerkat.baseURL)

  await expect(page.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
  const dev = lane(page, DEV)
  await expect(dev.getByText('Add search')).toBeVisible()
  await expect(dev.getByRole('button', { name: 't3 working' })).toBeVisible()
  await expect(dev.getByText('no ticket')).toBeVisible()
  const waiting = lane(page, WAITING_SECTION)
  await expect(waiting.getByText('Pick a map style')).toBeVisible()
  await expect(lane(page, TODO).getByText('Nothing here')).toBeVisible()
  await expect(page.getByText('Plan the heron map')).toHaveCount(0)
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(dev.getByText('#7')).toBeVisible()
  await expect(lane(page, TEST)).toBeVisible()
  await expect(lane(page, REVIEW)).toBeVisible()
  await expect(lane(page, DONE)).toBeVisible()
})

test('moves a card when its worker is labelled, without a reload', async ({ page, meerkat }) => {
  await page.goto(meerkat.baseURL)
  await expect(lane(page, DEV).getByText('Add search')).toBeVisible()
  await markPage(page)

  meerkat.fake.setTerminals([{ ...WORKER, labels: { ...WORKER.labels, stage: 'review' } }])
  meerkat.fake.pushEvent('labels', 't3')

  await expect(lane(page, REVIEW).getByText('Add search')).toBeVisible()
  await stillSamePage(page)
})

test('shows a new WAITING.json item in the waiting section without a reload', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.baseURL)
  await expect(lane(page, WAITING_SECTION).getByText('Pick a map style')).toBeVisible()
  await markPage(page)

  const items = [...JSON.parse(WAITING).items, { n: 13, text: 'Rotate the lynx key', repo: 'lynx' }]
  await writeFile(join(meerkat.orchDir, 'WAITING.json'), JSON.stringify({ items }))

  await expect(lane(page, WAITING_SECTION).getByText('Rotate the lynx key')).toBeVisible()
  await stillSamePage(page)
})

test('creates and moves tickets from the CLI, live on the page', async ({ page, meerkat }) => {
  await page.goto(meerkat.baseURL)
  await expect(lane(page, DEV).getByText('Add search')).toBeVisible()
  await markPage(page)

  const added = await meerkat.cli([
    'ticket',
    'add',
    'Search ranking',
    '--project',
    'lynx',
    '--session',
    'lynx-search',
    '--status',
    'dev',
  ])
  expect(added).toEqual({ code: 0, stdout: 'k1\n', stderr: '' })
  const dev = lane(page, DEV)
  await expect(dev.getByText('Search ranking')).toBeVisible()
  await expect(dev.getByRole('button', { name: 't3 working' })).toBeVisible()
  await expect(page.getByText('Add search')).toHaveCount(0)

  expect(await meerkat.cli(['ticket', 'move', 'k1', 'test'])).toMatchObject({ code: 0 })
  await expect(lane(page, TEST).getByText('Search ranking')).toBeVisible()

  expect(await meerkat.cli(['ticket', 'move', 'k9', 'done'])).toEqual({
    code: 1,
    stdout: '',
    stderr: 'meerkat: no ticket k9\n',
  })
  await stillSamePage(page)
})

test('animates a worker mark only while it works, and stills it under reduced motion', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.baseURL)
  const chip = lane(page, DEV).getByRole('button', { name: /^t3 working · / })
  await expect(chip.locator('.activity-working')).toBeVisible()
  const animation = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((dot) => dot.ownerDocument.defaultView?.getComputedStyle(dot).animationName)
  expect(await animation('.activity-working span')).toBe('activity-pulse')
  await markPage(page)

  meerkat.fake.setTerminals([{ ...WORKER, status: { app: 'claude-code', state: 'blocked' } }])
  meerkat.fake.pushStatus('t3', 'blocked')

  const asking = lane(page, REVIEW).getByRole('button', { name: /^t3 waiting for input · / })
  await expect(asking.locator('.activity-blocked')).toBeVisible()
  await expect(page.locator('.activity-working')).toHaveCount(0)
  await stillSamePage(page)

  meerkat.fake.setTerminals([WORKER])
  meerkat.fake.pushStatus('t3', 'working')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.activity-working')).toBeVisible()
  expect(await animation('.activity-working span')).toBe('none')
})

test('catches up after the network drops, without a reload', async ({ page, meerkat }) => {
  await page.goto(meerkat.baseURL)
  await expect(lane(page, DEV).getByText('Add search')).toBeVisible()
  await markPage(page)

  await page.context().setOffline(true)
  expect(
    await meerkat.cli(['ticket', 'add', 'Offline move', '--project', 'lynx', '--status', 'review'])
  ).toMatchObject({
    code: 0,
  })
  await page.context().setOffline(false)

  await expect(lane(page, REVIEW).getByText('Offline move')).toBeVisible()
  await stillSamePage(page)
})

test('drags a worker card to another lane and moves it back from its menu', async ({
  page,
  meerkat,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(meerkat.baseURL)
  const card = page.getByRole('listitem').filter({ hasText: 'Add search' })
  await expect(lane(page, DEV).getByText('Add search')).toBeVisible()

  await card.dragTo(lane(page, TEST))

  await expect(lane(page, TEST).getByText('lynx-search', { exact: true })).toBeVisible()
  await expect(page.getByText('no ticket')).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Move lynx-search to' }).selectOption('review')
  await expect(lane(page, REVIEW).getByText('lynx-search', { exact: true })).toBeVisible()
  expect(await meerkat.cli(['ticket', 'list'])).toMatchObject({
    stdout: 'k1  review  lynx  lynx-search  lynx-search\n',
  })
})

test('stacks the lanes on a phone, with a bar that jumps to each', async ({ page, meerkat }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(meerkat.baseURL)

  const bar = page.getByRole('navigation', { name: 'Lanes' })
  await expect(bar.getByRole('button')).toHaveText([
    'To do 0',
    'In development 1',
    'Test 0',
    'Review 0',
    'Done 0',
  ])
  await bar.getByRole('button', { name: 'In development 1' }).click()
  const card = lane(page, DEV).getByRole('listitem')
  await expect(card.getByText('Add search')).toBeInViewport()
  expect(await rightEdge(card)).toBeLessThanOrEqual(390)
  const width = await page.evaluate('document.documentElement.scrollWidth')
  expect(width).toBeLessThanOrEqual(390)
})

test('opens a worker session from its chip and comes back with the tab', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.baseURL)

  await page.getByRole('button', { name: 't3 working' }).click()

  await expect(page).toHaveURL(/\?view=sessions&s=t3$/)
  await expect(page.getByRole('region', { name: 'Session lynx-search' })).toBeVisible()
  await page.getByRole('link', { name: 'Projects' }).click()
  await expect(page).toHaveURL(`${meerkat.baseURL}/`)
  await expect(lane(page, DEV)).toBeVisible()
})

test('warns on the projects board when Herdr is down', async ({ page, meerkat }) => {
  await page.goto(meerkat.baseURL)
  await expect(lane(page, DEV).getByText('Add search')).toBeVisible()

  await meerkat.fake.stop()

  await expect(page.getByText('Herdr is not reachable — showing last known state')).toBeVisible({
    timeout: 10_000,
  })
})

test('back from the projects tab returns to the open session', async ({ page, meerkat }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${meerkat.baseURL}/?view=sessions&s=t3`)
  await expect(page.getByRole('region', { name: 'Session lynx-search' })).toBeVisible()

  await page.getByRole('link', { name: 'Projects' }).click()
  await expect(lane(page, DEV)).toBeVisible()
  await page.goBack()

  await expect(page).toHaveURL(/\?view=sessions&s=t3$/)
  await expect(page.getByRole('region', { name: 'Session lynx-search' })).toBeVisible()
})

async function rightEdge(locator: Locator): Promise<number> {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('element is not laid out')
  return box.x + box.width
}

test.describe('a waiting item with a long URL', () => {
  test.use({
    orchFiles: {
      'TASKS.md': TASKS,
      'WAITING.json': JSON.stringify({
        items: [
          {
            n: 52,
            text: 'Add the token at https://console.cloud.google.com/security/secret-manager/secret/switchbot-token/versions?project=gecko-913c02 then say done',
            repo: 'gecko',
          },
        ],
      }),
    },
  })

  test('wraps the URL inside its card on a phone', async ({ page, meerkat }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(meerkat.baseURL)

    const card = lane(page, WAITING_SECTION).getByRole('listitem')
    const text = card.getByText(/switchbot-token/)
    await expect(text).toBeVisible()
    expect(await rightEdge(text)).toBeLessThanOrEqual(await rightEdge(card))
  })
})

test.describe('without TASKS.md', () => {
  test.use({ orchFiles: { 'WAITING.json': WAITING } })

  test('keeps the cards inside a phone screen under the long banner', async ({ page, meerkat }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(meerkat.baseURL)

    await expect(page.getByText(/TASKS.md not found at/)).toBeVisible()
    const card = lane(page, DEV).getByRole('listitem')
    await expect(card).toBeVisible()
    expect(await rightEdge(card)).toBeLessThanOrEqual(390)
  })
})

test.describe('with a board taller than the phone', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ n: i + 1, text: `Item ${i + 1}` }))
  test.use({ orchFiles: { 'TASKS.md': TASKS, 'WAITING.json': JSON.stringify({ items }) } })

  test('keeps the lane bar at its full height', async ({ page, meerkat }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(meerkat.baseURL)

    const bar = page.getByRole('navigation', { name: 'Lanes' })
    const button = bar.getByRole('button', { name: 'To do 0' })
    await expect(button).toBeVisible()
    const barBox = await bar.boundingBox()
    const buttonBox = await button.boundingBox()
    if (barBox === null || buttonBox === null) throw new Error('lane bar is not laid out')
    expect(barBox.y + barBox.height).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height)
  })
})
