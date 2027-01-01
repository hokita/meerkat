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
  orchFiles: { 'TASKS.md': TASKS },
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
const PRE_DEPLOY = /^Pre-deploy \d+$/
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
  await expect(lane(page, WAITING_SECTION)).toContainText('Nothing is waiting for your reply.')
  await expect(lane(page, TODO).getByText('Nothing here')).toBeVisible()
  await expect(page.getByText('Plan the heron map')).toHaveCount(0)
  await expect(page.getByRole('listitem')).toHaveCount(1)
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

  expect(await meerkat.cli(['ticket', 'move', 'k1', 'pre-deploy'])).toEqual({
    code: 0,
    stdout: 'k1 pre-deploy\n',
    stderr: '',
  })
  const preDeploy = lane(page, PRE_DEPLOY)
  await expect(preDeploy.getByText('Search ranking')).toBeVisible()
  await expect(preDeploy.getByRole('button', { name: 't3 working' })).toBeVisible()

  expect(await meerkat.cli(['ticket', 'move', 'k9', 'done'])).toEqual({
    code: 1,
    stdout: '',
    stderr: 'meerkat: no ticket k9\n',
  })
  await stillSamePage(page)
})

for (const width of [1280, 390]) {
  test(`narrows the lanes to one repo and names the projects left out, ${width} px wide`, async ({
    page,
    meerkat,
  }) => {
    await page.setViewportSize({ width, height: 844 })
    await Promise.all([
      meerkat.cli(['ticket', 'add', 'Nest cam', '--project', 'heron', '--status', 'dev']),
      meerkat.cli(['ticket', 'add', 'Old map', '--project', 'lynx', '--status', 'done']),
      meerkat.cli(['ticket', 'add', 'Word quiz', '--project', 'penguin', '--status', 'dev']),
    ])
    await page.goto(meerkat.baseURL)

    const filter = page.getByRole('group', { name: 'Repo' })
    await expect(filter.getByRole('button')).toHaveText(['All 3', 'lynx 2', 'heron 1'])
    await expect(
      page.getByText('Not in MEERKAT_PROJECTS, so not shown: penguin (1 ticket)')
    ).toBeVisible()
    await expect(page.getByText('Word quiz')).toHaveCount(0)

    await filter.getByRole('button', { name: 'heron 1' }).click()

    await expect(lane(page, DEV).getByRole('listitem')).toHaveText([/Nest cam/])
    await expect(lane(page, DONE).getByText('Nothing here')).toBeVisible()
    expect(await rightEdge(filter)).toBeLessThanOrEqual(width)

    await page.reload()
    await expect(filter.getByRole('button', { name: 'heron 1' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await filter.getByRole('button', { name: 'All 3' }).click()
    await expect(lane(page, DONE).getByText('Old map')).toBeVisible()
  })
}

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

  const asking = lane(page, DEV).getByRole('button', { name: /^t3 waiting for input · / })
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
  await page.getByRole('combobox', { name: 'Move lynx-search to' }).selectOption('pre-deploy')
  await expect(lane(page, PRE_DEPLOY).getByText('lynx-search', { exact: true })).toBeVisible()
  expect(await meerkat.cli(['ticket', 'list'])).toMatchObject({
    stdout: 'k1  pre-deploy  lynx  lynx-search  lynx-search\n',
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
    'Pre-deploy 0',
    'Deploying 0',
    'Done 0',
  ])
  expect(await rightEdge(bar.getByRole('button', { name: 'Done 0' }))).toBeLessThanOrEqual(390)
  await bar.getByRole('button', { name: 'In development 1' }).click()
  const card = lane(page, DEV).getByRole('listitem')
  await expect(card.getByText('Add search')).toBeInViewport()
  const heading = await laidOut(lane(page, DEV).getByRole('heading'))
  const barBox = await laidOut(bar)
  expect(heading.y).toBeGreaterThanOrEqual(barBox.y + barBox.height)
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

async function laidOut(locator: Locator) {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('element is not laid out')
  return box
}

async function rightEdge(locator: Locator): Promise<number> {
  const box = await laidOut(locator)
  return box.x + box.width
}

test.describe('with a WAITING.json left in the orch folder', () => {
  test.use({
    orchFiles: {
      'TASKS.md': TASKS,
      'WAITING.json': JSON.stringify({ items: [{ n: 12, text: 'Pick a map style' }] }),
    },
  })

  test('ignores it', async ({ page, meerkat }) => {
    await page.goto(meerkat.baseURL)

    await expect(lane(page, WAITING_SECTION)).toContainText('Nothing is waiting for your reply.')
    await expect(page.getByText('Pick a map style')).toHaveCount(0)
    await expect(page.getByText(/WAITING\.json/)).toHaveCount(0)
  })
})

test.describe('without TASKS.md', () => {
  test.use({ orchFiles: {} })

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
  test('keeps the lane bar at its full height', async ({ page, meerkat }) => {
    await Promise.all(
      Array.from({ length: 30 }, (_, i) => meerkat.cli(['waiting', 'add', `Item ${i + 1}`]))
    )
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
