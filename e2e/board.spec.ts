import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'
import { fakeTerminal } from '../test-support/fake-hc.js'

function group(page: Page, title: string) {
  return page.getByRole('region', { name: title, exact: true })
}

function agent(address: string, name: string | null, state: string) {
  return fakeTerminal({ address, name, status: { app: 'claude-code', state } })
}

const agents = {
  done: agent('t1', 'done-one', 'done'),
  blocked: agent('t2', 'blocked-one', 'blocked'),
  working: agent('t3', 'working-one', 'working'),
  idle: agent('t4', 'idle-one', 'idle'),
  unnamed: agent('t5', null, 'idle'),
  shell: fakeTerminal({ address: 't6', name: 'plain-shell', status: null }),
}

const initialTerminals = Object.values(agents)

function screen(name: string): string {
  return readFileSync(new URL(`../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function changeStatus(meerkat: Meerkat, address: string, state: string): void {
  const moved = Object.values(agents).map((terminal) =>
    terminal.address === address ? { ...terminal, status: { app: 'claude-code', state } } : terminal
  )
  meerkat.fake.setTerminals(moved)
  meerkat.fake.pushStatus(address, state)
}

test.use({ initialCore: { terminals: initialTerminals } })

test('shows sessions in groups', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  await expect(page.locator('section.group h2 > span:first-child')).toHaveText([
    'Waiting for you',
    'Done',
    'Working',
    'Idle',
  ])
  await expect(
    group(page, 'Waiting for you').getByRole('button', { name: /blocked-one/ })
  ).toBeVisible()
  await expect(group(page, 'Done').getByRole('button', { name: /done-one/ })).toBeVisible()
  await expect(group(page, 'Working').getByRole('button', { name: /working-one/ })).toBeVisible()
  const idle = group(page, 'Idle')
  await expect(idle.getByRole('button', { name: /idle-one/ })).toBeVisible()
  await expect(idle.getByText('(unnamed)')).toBeVisible()
  await expect(page.getByRole('button', { name: /plain-shell/ })).toHaveCount(0)
})

const VISIBLE_TEXT_SIZES = `[...new Set([...document.querySelectorAll('body *')]
  .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ''))
  .filter((el) => el.getClientRects().length > 0)
  .map((el) => getComputedStyle(el).fontSize))]`

async function visibleTextSizes(page: Page): Promise<string[]> {
  const sizes: unknown = await page.evaluate(VISIBLE_TEXT_SIZES)
  if (!Array.isArray(sizes) || !sizes.every((size) => typeof size === 'string')) {
    throw new Error('font sizes were not a list of strings')
  }
  return sizes
}

test('group headings are in sentence case', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  for (const heading of await page.locator('section.group h2').all()) {
    await expect(heading).toHaveCSS('text-transform', 'none')
  }
})

test('the list and the open pane use at most four font sizes', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.idle.address, 'output')
  await page.goto(meerkat.sessionsURL)
  await expect(page.locator('button.row').first()).toBeVisible()
  const board = await visibleTextSizes(page)
  expect(board.length, board.join(', ')).toBeLessThanOrEqual(4)
  await page.getByRole('button', { name: /idle-one/ }).click()
  await expect(page.getByRole('region', { name: /^Session / }).locator('pre')).toHaveText('output')
  const drawer = await visibleTextSizes(page)
  expect(drawer.length, drawer.join(', ')).toBeLessThanOrEqual(4)
})

const VISIBLE_RADII = `[...new Set([...document.querySelectorAll('body *')]
  .filter((el) => el.getClientRects().length > 0)
  .map((el) => getComputedStyle(el).borderTopLeftRadius)
  .filter((radius) => radius !== '0px'))]`

async function visibleRadii(page: Page): Promise<string[]> {
  const radii: unknown = await page.evaluate(VISIBLE_RADII)
  if (!Array.isArray(radii) || !radii.every((radius) => typeof radius === 'string')) {
    throw new Error('radii were not a list of strings')
  }
  return radii
}

test('the list and the open pane use one radius plus full-round pills', async ({
  page,
  meerkat,
}) => {
  meerkat.fake.setRead(agents.idle.address, 'output')
  await page.goto(meerkat.sessionsURL)
  await expect(page.locator('button.row').first()).toBeVisible()
  const board = await visibleRadii(page)
  await page.getByRole('button', { name: /idle-one/ }).click()
  await expect(page.getByRole('region', { name: /^Session / }).locator('pre')).toHaveText('output')
  const drawer = await visibleRadii(page)
  const radii = [...new Set([...board, ...drawer])].sort()
  expect(radii).toEqual(['6px', '999px'])
})

test('shows an error session in Waiting for you', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  await expect(group(page, 'Idle').getByRole('button', { name: /idle-one/ })).toBeVisible()
  changeStatus(meerkat, agents.idle.address, 'error')
  const card = group(page, 'Waiting for you').getByRole('button', { name: /idle-one/ })
  await expect(card).toBeVisible({ timeout: 2000 })
  await expect(card.locator('.pill-error')).toHaveText('error')
})

test('moves a card when status changes', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  await expect(group(page, 'Working').getByRole('button', { name: /working-one/ })).toBeVisible()
  changeStatus(meerkat, agents.working.address, 'blocked')
  await expect(
    group(page, 'Waiting for you').getByRole('button', { name: /working-one/ })
  ).toBeVisible({ timeout: 2000 })
  changeStatus(meerkat, agents.working.address, 'done')
  await expect(group(page, 'Done').getByRole('button', { name: /working-one/ })).toBeVisible({
    timeout: 2000,
  })
  await expect(
    group(page, 'Waiting for you').getByRole('button', { name: /working-one/ })
  ).toHaveCount(0)
})

test('stacks the groups in one list that fits the width', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  const groups = page.locator('section.group')
  await expect(groups).toHaveCount(4)
  for (const [width, height] of [
    [1280, 800],
    [1024, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height })
    const boxes = await Promise.all((await groups.all()).map((section) => section.boundingBox()))
    const lefts = new Set(boxes.map((box) => Math.round(box?.x ?? -1)))
    expect(lefts.size, `one column at ${width}px`).toBe(1)
    const tops = boxes.map((box) => box?.y ?? -1)
    expect(tops, `groups top to bottom at ${width}px`).toEqual([...tops].sort((a, b) => a - b))
    const fits: unknown = await page.evaluate(
      'document.documentElement.scrollWidth <= window.innerWidth'
    )
    expect(fits, `no horizontal scroll at ${width}px`).toBe(true)
  }
})

test.describe('with a long name and title', () => {
  const long = fakeTerminal({
    address: 't7',
    name: 'a-very-long-session-name-without-any-spaces-at-all',
    title: 'Rewrite the retry and backoff logic for the bookmark sync worker and its tests',
    status: { app: 'claude-code', state: 'working' },
  })
  test.use({ initialCore: { terminals: [...initialTerminals, long] } })

  test('wraps them on a phone instead of scrolling sideways', async ({ page, meerkat }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(meerkat.sessionsURL)
    const row = page.getByRole('button', { name: /a-very-long-session-name/ })
    await expect(row).toContainText('bookmark sync worker and its tests')
    const fits: unknown = await page.evaluate(
      'document.documentElement.scrollWidth <= window.innerWidth'
    )
    expect(fits).toBe(true)
  })
})

test('pane stays on a session that moves from Waiting for you to Done', async ({
  page,
  meerkat,
}) => {
  meerkat.fake.setRead(agents.blocked.address, 'question')
  await page.goto(meerkat.sessionsURL)
  await group(page, 'Waiting for you')
    .getByRole('button', { name: /blocked-one/ })
    .click()
  const pane = page.getByRole('region', { name: 'Session blocked-one' })
  await expect(pane.locator('pre')).toHaveText('question')
  changeStatus(meerkat, agents.blocked.address, 'done')
  await expect(group(page, 'Done').getByRole('button', { name: /blocked-one/ })).toBeAttached({
    timeout: 2000,
  })
  await expect(pane).toBeVisible()
  await expect(pane.getByText('Session closed')).toHaveCount(0)
})

test('opens output', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.working.address, 'hello \x1b[32mworld\x1b[0m <b>x</b>')
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /working-one/ }).click()
  const pane = page.getByRole('region', { name: /^Session / })
  await expect(pane.locator('pre')).toHaveText('hello world <b>x</b>')
  await expect(pane.locator('b')).toHaveCount(0)
})

test('opens a session beside the list and keeps it in the URL', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.working.address, 'output')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(meerkat.sessionsURL)
  const row = page.getByRole('button', { name: /working-one/ })
  await row.click()
  const pane = page.getByRole('region', { name: 'Session working-one' })
  await expect(pane.locator('pre')).toHaveText('output')
  await expect(page).toHaveURL(/[?&]s=t3$/)
  await expect(row).toHaveAttribute('aria-current', 'true')
  await expect(row).toBeFocused()
  const [list, open] = await Promise.all([group(page, 'Working').boundingBox(), pane.boundingBox()])
  expect(list !== null && open !== null && list.x + list.width <= open.x).toBe(true)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Session working-one' }).locator('pre')).toHaveText(
    'output'
  )
})

test('Tab walks from the list into the pane and Shift+Tab back, with no trap', async ({
  page,
  meerkat,
}) => {
  meerkat.fake.setRead(agents.working.address, 'output')
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /working-one/ }).click()
  const refresh = page.getByRole('button', { name: 'Refresh' })
  await expect(page.getByRole('region', { name: 'Output' }).locator('pre')).toHaveText('output')
  for (let press = 0; press < 10; press += 1) {
    await page.keyboard.press('Tab')
    const onRefresh: unknown = await page.evaluate(
      "document.activeElement?.textContent === 'Refresh'"
    )
    if (onRefresh === true) break
  }
  await expect(refresh).toBeFocused()
  let inList: unknown = false
  for (let press = 0; press < 10 && inList !== true; press += 1) {
    await page.keyboard.press('Shift+Tab')
    inList = await page.evaluate("document.activeElement?.closest('.inbox-list') !== null")
  }
  expect(inList).toBe(true)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the list opens a detail page with a way back to the row', async ({ page, meerkat }) => {
    meerkat.fake.setRead(agents.working.address, 'output')
    await page.goto(meerkat.sessionsURL)
    const row = page.getByRole('button', { name: /working-one/ })
    await row.click()
    const pane = page.getByRole('region', { name: 'Session working-one' })
    await expect(pane.locator('pre')).toHaveText('output')
    await expect(row).toBeHidden()
    await expect(pane.getByRole('heading', { name: 'working-one' })).toBeFocused()
    await pane.getByRole('link', { name: 'All sessions' }).click()
    await expect(pane).toBeHidden()
    await expect(row).toBeFocused()
    await expect(page).not.toHaveURL(/s=/)
  })

  test('Escape and the browser back button return to the list', async ({ page, meerkat }) => {
    meerkat.fake.setRead(agents.working.address, 'output')
    await page.goto(meerkat.sessionsURL)
    const row = page.getByRole('button', { name: /working-one/ })
    await row.click()
    const pane = page.getByRole('region', { name: 'Session working-one' })
    await expect(pane.locator('pre')).toHaveText('output')
    await page.keyboard.press('Escape')
    await expect(row).toBeFocused()
    await row.click()
    await expect(pane).toBeVisible()
    await page.goBack()
    await expect(row).toBeVisible()
    await expect(pane).toBeHidden()
  })

  test('a link to a session opens its detail page', async ({ page, meerkat }) => {
    meerkat.fake.setRead(agents.working.address, 'output')
    await page.goto(`${meerkat.baseURL}/?s=t3`)
    await expect(
      page.getByRole('region', { name: 'Session working-one' }).locator('pre')
    ).toHaveText('output')
    await expect(page.getByRole('button', { name: /working-one/ })).toBeHidden()
  })
})

test('a link to an address Herdr does not have says so and offers the list', async ({
  page,
  meerkat,
}) => {
  await page.goto(`${meerkat.baseURL}/?s=t99`)
  await expect(
    page.getByText('Herdr has no session at this address. Pick one from the list.')
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /working-one/ })).toBeVisible()
  const reads = meerkat.fake.received.filter((entry) =>
    JSON.stringify(entry.params).includes('t99')
  )
  expect(reads).toEqual([])
})

test('session closes while output is open', async ({ page, meerkat }) => {
  const address = agents.working.address
  meerkat.fake.setRead(address, 'output')
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /working-one/ }).click()
  await expect(page.getByRole('region', { name: /^Session / }).locator('pre')).toHaveText('output')
  const remaining = Object.values(agents).filter((terminal) => terminal.address !== address)
  meerkat.fake.setTerminals(remaining)
  meerkat.fake.pushEvent('finished', address)
  meerkat.fake.setRead(address, null)
  await expect(
    page.getByRole('region', { name: /^Session / }).getByText('Session closed')
  ).toBeVisible({
    timeout: 10_000,
  })
})

test('survives a Herdr restart', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  await expect(page.getByRole('button', { name: /idle-one/ })).toBeVisible()
  const banner = page.getByText('Herdr is not reachable — showing last known state')
  await meerkat.fake.stop()
  await expect(banner).toBeVisible({ timeout: 10_000 })
  meerkat.fake.setTerminals([agent('t9', 'reborn', 'working')])
  await meerkat.fake.restart()
  await expect(banner).toBeHidden({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: /reborn/ })).toBeVisible({ timeout: 10_000 })
})

test('keeps stale cards at full opacity with a dashed border while Herdr is down', async ({
  page,
  meerkat,
}) => {
  await page.goto(meerkat.sessionsURL)
  const card = page.getByRole('button', { name: /idle-one/ })
  await expect(card).toHaveCSS('border-top-style', 'solid')
  await meerkat.fake.stop()
  await expect(page.getByText('Herdr is not reachable — showing last known state')).toBeVisible({
    timeout: 10_000,
  })
  await expect(card).toHaveAttribute('data-stale', 'true')
  await expect(card).not.toHaveAttribute('aria-disabled')
  await expect(card).toHaveCSS('opacity', '1')
  await expect(card).toHaveCSS('border-top-style', 'dashed')
})

test.describe('with 60 sessions', () => {
  const many = Array.from({ length: 60 }, (_, index) =>
    agent(`t${100 + index}`, `many-${index}`, 'working')
  )
  test.use({ initialCore: { terminals: many } })

  test('renders 60 sessions', async ({ page, meerkat }) => {
    await page.goto(meerkat.sessionsURL)
    await expect(page.locator('button.row')).toHaveCount(60)
    const subscribes = meerkat.fake.received.filter((entry) => entry.method === 'events.subscribe')
    expect(subscribes).toEqual([{ method: 'events.subscribe', params: {} }])
  })

  test('opens output for one of 60 sessions', async ({ page, meerkat }) => {
    const last = many.at(-1)
    if (last === undefined) throw new Error('no sessions')
    meerkat.fake.setRead(last.address, 'many output')
    await page.goto(meerkat.sessionsURL)
    await page.getByRole('button', { name: /many-59/ }).click()
    await expect(page.getByRole('region', { name: /^Session / }).locator('pre')).toHaveText(
      'many output'
    )
  })
})

test.describe('with progress reads', () => {
  test.use({
    initialReads: {
      [agents.working.address]:
        '⏺ Bash(npm test)\n  ⎿  ok\n\n⏺ Tests are green; writing the docs next.\n\n❯ ',
    },
  })

  function sessionMeta(page: Page) {
    return page.getByRole('region', { name: 'Session working-one' }).locator('.meta')
  }

  test('shows progress in the pane header and updates it on status change', async ({
    page,
    meerkat,
  }) => {
    await page.goto(meerkat.sessionsURL)
    await group(page, 'Working')
      .getByRole('button', { name: /working-one/ })
      .click()
    await expect(sessionMeta(page)).toContainText('Tests are green; writing the docs next.')
    await expect(sessionMeta(page)).toContainText(/updated ≥ \d+s ago/)

    meerkat.fake.setRead(agents.working.address, '⏺ Docs written; all checks pass.')
    changeStatus(meerkat, agents.working.address, 'done')
    await expect(group(page, 'Done').getByRole('button', { name: /working-one/ })).toBeAttached()
    await expect(sessionMeta(page)).toContainText('Docs written; all checks pass.')
    await expect(sessionMeta(page)).toContainText(/updated \d+s ago/)
  })

  test('shows the newest sentence for a blocked session from a screen-only read', async ({
    page,
    meerkat,
  }) => {
    await page.goto(meerkat.sessionsURL)
    await group(page, 'Working')
      .getByRole('button', { name: /working-one/ })
      .click()
    await expect(sessionMeta(page)).toContainText('Tests are green; writing the docs next.')

    meerkat.fake.setRead(
      agents.working.address,
      '⏺ Need your OK to proceed.\n─────\n Do you want to proceed?\n ❯ 1. Yes\n   2. No',
      'blocked'
    )
    changeStatus(meerkat, agents.working.address, 'blocked')
    await expect(
      group(page, 'Waiting for you').getByRole('button', { name: /working-one/ })
    ).toBeAttached()
    await expect(sessionMeta(page)).toContainText('Need your OK to proceed.')
  })
})

test('only read methods reach hc', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.working.address, 'text')
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /working-one/ }).click()
  await expect(page.getByRole('region', { name: /^Session / }).locator('pre')).toHaveText('text')
  changeStatus(meerkat, agents.working.address, 'done')
  await expect(group(page, 'Done').getByRole('button', { name: /working-one/ })).toBeVisible()
  await meerkat.fake.restart()
  await expect(page.getByRole('button', { name: /idle-one/ })).toBeVisible()
  expect(meerkat.fake.received.length).toBeGreaterThan(0)
})

test('opens the session that has waited longest on a wide screen, without a history entry', async ({
  page,
  meerkat,
}) => {
  meerkat.fake.setRead(agents.blocked.address, screen('permission-bash.txt'))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(meerkat.sessionsURL)
  await expect(page.getByRole('region', { name: 'Session blocked-one' })).toBeVisible()
  await expect(page).toHaveURL(/[?&]s=t2$/)
  await page.getByRole('button', { name: /working-one/ }).click()
  await expect(page.getByRole('region', { name: 'Session working-one' })).toBeVisible()
  await expect(page).toHaveURL(/[?&]s=t3$/)
  await page.goBack()
  await expect(page).toHaveURL('about:blank')
})

test('leaves the list in view on a phone', async ({ page, meerkat }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(meerkat.sessionsURL)
  await expect(page.getByRole('button', { name: /blocked-one/ })).toBeVisible()
  await expect(page.getByRole('region', { name: /^Session / })).toBeHidden()
  await expect(page).toHaveURL(meerkat.sessionsURL)
})

test.describe('with a permission prompt on screen', () => {
  test.use({ initialReads: { [agents.blocked.address]: screen('permission-bash.txt') } })

  test('a waiting row shows the question of its prompt', async ({ page, meerkat }) => {
    await page.goto(meerkat.sessionsURL)
    await expect(page.getByRole('button', { name: /blocked-one/ })).toContainText(
      'Bash command: Do you want to proceed?'
    )
    changeStatus(meerkat, agents.blocked.address, 'working')
    await expect(
      group(page, 'Working').getByRole('button', { name: /blocked-one/ })
    ).not.toContainText('Do you want to proceed?')
  })
})

test('the header says how many sessions need you', async ({ page, meerkat }) => {
  await page.goto(meerkat.sessionsURL)
  await expect(page.locator('header.app-header')).toContainText('1 needs you · 1 working')
  changeStatus(meerkat, agents.blocked.address, 'done')
  await expect(page.locator('header.app-header')).toContainText('Nothing needs you · 1 working')
})

test('rejects a foreign Host', async ({ request, meerkat }) => {
  const response = await request.get(meerkat.baseURL, {
    headers: { Host: 'evil.example:43219' },
  })
  expect(response.status()).toBe(421)
  const names = Object.keys(response.headers())
  expect(names.filter((name) => name.startsWith('access-control-'))).toEqual([])
})

test.describe('while Herdr has not answered yet', () => {
  test.use({ subscribeDelayMs: 3000 })

  test('shows a loading board instead of the empty message, then the sessions', async ({
    page,
    meerkat,
  }) => {
    await page.goto(meerkat.sessionsURL)
    await expect(page.getByRole('status')).toHaveText('Loading sessions…')
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(4)
    await expect(page.getByText(/No agent sessions yet/)).toHaveCount(0)
    await expect(page.getByText(/needs? you/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /blocked-one/ })).toBeVisible({
      timeout: 10_000,
    })
    await expect(page.getByText('Loading sessions…')).toHaveCount(0)
  })
})
