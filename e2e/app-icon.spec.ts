import { devices } from '@playwright/test'
import { expect, test } from './fixtures.js'

const { defaultBrowserType, ...iPhone } = devices['iPhone 15']

test.use({ ...iPhone, browserName: defaultBrowserType })

const HEAD_LINKS = [
  { selector: 'link[rel="icon"][sizes="32x32"]', type: 'image/png' },
  { selector: 'link[rel="icon"][sizes="16x16"]', type: 'image/png' },
  { selector: 'link[rel="apple-touch-icon"]', type: 'image/png' },
  { selector: 'link[rel="manifest"]', type: 'application/manifest+json; charset=utf-8' },
]

test('the page head links icons and a manifest that load in iPhone WebKit', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.baseURL)

  for (const { selector, type } of HEAD_LINKS) {
    const href = await page.locator(selector).getAttribute('href')
    expect(href, selector).not.toBeNull()
    const reply = await page.request.get(new URL(href ?? '', page.url()).toString())
    expect(reply.status(), selector).toBe(200)
    expect(reply.headers()['content-type'], selector).toBe(type)
  }
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
    'content',
    'Meerkat'
  )
})
