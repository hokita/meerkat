import type { APIRequestContext } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'
import { historyBody } from './github-history.js'

const MINUTE = 60_000
const NOW = Date.now()
const iso = (ms: number): string => new Date(ms).toISOString()

const GITHUB = JSON.stringify({
  data: {
    viewer: {
      repositories: {
        nodes: [
          {
            name: 'lynx',
            nameWithOwner: 'hokita/lynx',
            pushedAt: iso(NOW - MINUTE),
            isArchived: false,
            pullRequests: { nodes: [] },
          },
        ],
      },
    },
  },
})

const LONG_SUBJECT =
  'Keep the rider on the bindings in every frame of a pinned clip, even when the course window reloads mid-run'

const HISTORY = historyBody([
  {
    oid: 'c3c3c3c3c3',
    parents: ['c2c2c2c2c2'],
    message: `${LONG_SUBJECT}\n\nBody text that Meerkat drops`,
    committedDate: iso(NOW - 10 * MINUTE),
    runId: 3,
    jobs: [
      { name: 'Deploy frontend / deploy', conclusion: 'SUCCESS', startedAt: iso(NOW - 8 * MINUTE) },
      { name: 'Deploy backend', conclusion: 'SKIPPED', startedAt: iso(NOW - 8 * MINUTE) },
    ],
  },
  {
    oid: 'c2c2c2c2c2',
    parents: ['c1c1c1c1c1'],
    message: 'Add search',
    committedDate: iso(NOW - 20 * MINUTE),
  },
  {
    oid: 'c1c1c1c1c1',
    parents: ['c0c0c0c0c0'],
    message: 'First page',
    committedDate: iso(NOW - 30 * MINUTE),
    runId: 1,
    jobs: [
      {
        name: 'Deploy frontend / deploy',
        conclusion: 'SUCCESS',
        startedAt: iso(NOW - 28 * MINUTE),
      },
    ],
  },
])

test.use({ githubBody: GITHUB, historyBody: HISTORY })

async function githubRead(request: APIRequestContext, meerkat: Meerkat): Promise<void> {
  await expect
    .poll(async () => {
      const response = await request.get(`${meerkat.baseURL}/api/deploys`)
      const body: unknown = await response.json()
      return JSON.stringify(body).includes('"source":"github","state":"ok"')
    })
    .toBe(true)
}

for (const [device, size] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`lists each deploy with the commits it shipped on ${device}`, async ({
    page,
    request,
    meerkat,
  }) => {
    await page.setViewportSize(size)
    await githubRead(request, meerkat)
    await page.goto(meerkat.baseURL)
    await page.getByRole('link', { name: 'Deploys' }).click()

    await expect(page).toHaveURL(/\?view=deploys$/)
    await expect(page.getByRole('heading', { name: '2 deploys in 7 days' })).toBeVisible()
    const latest = page.getByRole('article').first()
    await expect(latest).toHaveAccessibleName(/^lynx Deploy frontend at \d\d:\d\d, succeeded$/)
    await expect(latest.getByRole('listitem')).toHaveText([
      new RegExp(`^c3c3c3c${LONG_SUBJECT}`),
      /^c2c2c2cAdd search/,
    ])
    await expect(latest.getByRole('link', { name: 'c3c3c3c' })).toHaveAttribute(
      'href',
      'https://github.com/hokita/lynx/commit/c3c3c3c3c3'
    )
    await expect(page.getByRole('article').last()).toContainText(
      'Earlier commits not listed: no earlier deploy of Deploy frontend in the last 30 days.'
    )
    await expect(page.getByText('Body text that Meerkat drops')).toHaveCount(0)
    const width = await page.evaluate('document.documentElement.scrollWidth')
    expect(width).toBeLessThanOrEqual(size.width)
  })
}

test('keeps the period and repo in the address across Timeline and Deploys', async ({
  page,
  request,
  meerkat,
}) => {
  await githubRead(request, meerkat)
  await page.goto(`${meerkat.baseURL}/?view=deploys`)
  await expect(page.getByRole('article')).toHaveCount(2)

  await page.getByRole('button', { name: 'Today' }).click()
  await page.getByRole('combobox', { name: 'Repo' }).selectOption('lynx')
  await expect(page).toHaveURL(/\?view=deploys&range=today&repo=lynx$/)

  await page.getByRole('link', { name: 'Timeline' }).click()
  await expect(page).toHaveURL(/\?view=timeline&range=today&repo=lynx$/)
  await page.getByRole('link', { name: 'Deploys' }).click()
  await expect(page.getByRole('combobox', { name: 'Repo' })).toHaveValue('lynx')
})
