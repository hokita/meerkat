import type { APIRequestContext } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'

const NOW = Date.now()
const iso = (ms: number): string => new Date(ms).toISOString()
const pad = (n: number): string => String(n).padStart(2, '0')
const today = new Date(NOW)
const TODAY = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`

const TASKS = [
  '| Date | Agent name | Repo | Workspace | Task | Status | Result |',
  '|---|---|---|---|---|---|---|',
  `| ${TODAY} | t3 | lynx | lynx-search | Add search | running | |`,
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
            pushedAt: iso(NOW - 1000),
            isArchived: false,
            pullRequests: { nodes: [] },
          },
        ],
      },
    },
  },
})

const ACTIVITY = JSON.stringify([
  [
    { id: 2, activity_type: 'pr_merge', after: 'abcdef1234', timestamp: iso(NOW - 1000) },
    { id: 1, activity_type: 'push', after: '1234567890', timestamp: iso(NOW - 2000) },
  ],
])

const RUNS = JSON.stringify([
  {
    workflow_runs: [
      {
        id: 9,
        name: 'Deploy Frontend',
        status: 'completed',
        conclusion: 'failure',
        created_at: iso(NOW - 1500),
        html_url: 'https://github.com/hokita/lynx/actions/runs/9',
      },
      {
        id: 8,
        name: 'CI',
        status: 'completed',
        conclusion: 'success',
        created_at: iso(NOW - 1500),
        html_url: 'https://github.com/hokita/lynx/actions/runs/8',
      },
    ],
  },
])

test.use({
  orchFiles: { 'TASKS.md': TASKS },
  githubBody: GITHUB,
  activityBody: ACTIVITY,
  runsBody: RUNS,
})

async function githubRead(request: APIRequestContext, meerkat: Meerkat): Promise<void> {
  await expect
    .poll(async () => {
      const response = await request.get(`${meerkat.baseURL}/api/timeline`)
      const body: unknown = await response.json()
      return JSON.stringify(body).includes('"source":"github","state":"ok"')
    })
    .toBe(true)
}

for (const [device, size] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`shows landings, a failed deploy and an open task per repo on ${device}`, async ({
    page,
    request,
    meerkat,
  }) => {
    await page.setViewportSize(size)
    await githubRead(request, meerkat)
    await page.goto(meerkat.baseURL)
    await page.getByRole('link', { name: 'Timeline' }).click()

    await expect(page).toHaveURL(/\?view=timeline$/)
    await expect(
      page.getByRole('heading', { name: '2 landings and 1 deploy in 7 days, 1 deploy failed' })
    ).toBeVisible()
    const lynx = page.getByRole('group', { name: 'lynx' })
    await expect(lynx.getByText('running: Add search')).toBeVisible()
    await lynx.getByRole('button').last().click()
    const detail = page.getByRole('region', { name: /^lynx, / })
    await expect(detail.getByRole('listitem')).toHaveText([
      /PR merge abcdef1$/,
      /Deploy Frontend failed$/,
      /Push 1234567$/,
      'runningAdd search',
    ])
    const width = await page.evaluate('document.documentElement.scrollWidth')
    expect(width).toBeLessThanOrEqual(size.width)
  })
}

test('keeps the range and repo in the address', async ({ page, request, meerkat }) => {
  await githubRead(request, meerkat)
  await page.goto(`${meerkat.baseURL}/?view=timeline`)
  await expect(page.getByRole('group', { name: 'lynx' })).toBeVisible()

  await page.getByRole('button', { name: 'Today' }).click()
  await page.getByRole('combobox', { name: 'Repo' }).selectOption('lynx')

  await expect(page).toHaveURL(/\?view=timeline&range=today&repo=lynx$/)
  await expect(page.getByRole('group', { name: 'lynx' }).getByRole('button')).toHaveCount(24)
  await page.goBack()
  await expect(page).toHaveURL(/\?view=timeline&range=today$/)
})
