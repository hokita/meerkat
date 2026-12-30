import type { APIRequestContext, Locator } from '@playwright/test'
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

test.use({
  initialCore: {
    terminals: [
      fakeTerminal({
        address: 't3',
        name: 'lynx-search',
        status: { app: 'claude-code', state: 'working' },
      }),
    ],
  },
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

test('opens on the projects board with waiting items and a lane per repo', async ({
  page,
  request,
  meerkat,
}) => {
  await githubRead(request, meerkat)
  await page.goto(meerkat.baseURL)

  await expect(page.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
  const waiting = page.getByRole('region', { name: '1 waiting for you' })
  await expect(waiting.getByRole('listitem')).toHaveText('12heronPick a map stylePlan')
  const lynx = page.getByRole('region', { name: 'lynx', exact: true })
  const review = lynx.getByRole('group', { name: 'In review' })
  await expect(review.getByText('Add search')).toBeVisible()
  await expect(review.getByRole('link', { name: '#7 waiting for Codex' })).toBeVisible()
  const heron = page.getByRole('region', { name: 'heron', exact: true })
  await expect(
    heron.getByRole('group', { name: 'Planned' }).getByText('needs you 12')
  ).toBeVisible()
})

test('puts the status on each card on a phone', async ({ page, request, meerkat }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await githubRead(request, meerkat)
  await page.goto(meerkat.baseURL)

  const lynx = page.getByRole('region', { name: 'lynx', exact: true })
  await expect(lynx.getByText('In review', { exact: true })).toBeVisible()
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
  await expect(page.getByRole('region', { name: 'lynx', exact: true })).toBeVisible()
})

test('warns on the projects board when Herdr is down', async ({ page, meerkat }) => {
  await page.goto(meerkat.baseURL)
  await expect(page.getByRole('region', { name: 'lynx', exact: true })).toBeVisible()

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
  await expect(page.getByRole('region', { name: 'lynx', exact: true })).toBeVisible()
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

    const card = page.getByRole('region', { name: '1 waiting for you' })
    const text = card.getByText(/switchbot-token/)
    await expect(text).toBeVisible()
    expect(await rightEdge(text)).toBeLessThanOrEqual(await rightEdge(card))
  })
})
