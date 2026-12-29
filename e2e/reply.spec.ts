import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Locator, Page } from '@playwright/test'
import { expect, test, type Meerkat } from './fixtures.js'
import { REPLY_METHODS } from '../src/server/hc/allowlist.js'
import { fakeTerminal, type ReceivedRequest } from '../test-support/fake-hc.js'

function agent(address: string, name: string, state: string) {
  return fakeTerminal({ address, name, status: { app: 'claude-code', state } })
}

const agents = {
  blocked: agent('t1', 'blocked-one', 'blocked'),
  asking: agent('t2', 'asking-one', 'blocked'),
  idle: agent('t3', 'idle-one', 'idle'),
  lost: agent('t4', 'lost-one', 'blocked'),
}

function screen(name: string): string {
  return readFileSync(new URL(`../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function inputs(meerkat: Meerkat): ReceivedRequest[] {
  return meerkat.fake.received.filter((entry) => REPLY_METHODS.has(entry.method))
}

function keys(terminal: string, pressed: string[]): ReceivedRequest {
  return { method: 'terminal.keys', params: { terminal, keys: pressed } }
}

async function openReply(page: Page, meerkat: Meerkat, name: RegExp): Promise<Locator> {
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name }).click()
  return page.getByRole('region', { name: /^Session / }).getByRole('region', { name: 'Reply' })
}

test.use({ initialCore: { terminals: Object.values(agents) } })

test('answers a permission only after the in-page confirm and shows the last reply', async ({
  page,
  meerkat,
}) => {
  const pane = agents.blocked.address
  meerkat.fake.setRead(pane, screen('permission-bash.txt'))
  meerkat.fake.onInput(() => meerkat.fake.setRead(pane, screen('idle-empty.txt')))
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /blocked-one/ }).click()
  const panel = page
    .getByRole('region', { name: /^Session / })
    .getByRole('region', { name: 'Reply' })
  await expect(
    page.getByRole('region', { name: /^Session / }).getByRole('region', { name: 'Output' })
  ).toContainText('touch made-by-bash.txt')
  await panel.getByRole('button', { name: 'Send "Yes"' }).click()
  await expect(panel.getByRole('button', { name: 'Cancel' })).toBeFocused()
  expect(inputs(meerkat)).toEqual([])
  await panel
    .getByRole('group', { name: 'Confirm reply' })
    .getByRole('button', { name: 'Send reply' })
    .click()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  expect(inputs(meerkat)).toEqual([keys(pane, ['1'])])
  await expect(page.getByRole('region', { name: /^Session / }).locator('.meta')).toContainText(
    /Answered "Yes" from Meerkat · /
  )
})

test('Esc on an idle screen Meerkat cannot read waits for the confirm', async ({
  page,
  meerkat,
}) => {
  const pane = agents.idle.address
  meerkat.fake.setRead(pane, screen('idle-draft.txt'))
  const panel = await openReply(page, meerkat, /idle-one/)
  await panel.getByRole('button', { name: 'Esc' }).click()
  await expect(panel.getByRole('button', { name: 'Cancel' })).toBeFocused()
  expect(inputs(meerkat)).toEqual([])
  await panel
    .getByRole('group', { name: 'Confirm reply' })
    .getByRole('button', { name: 'Send reply' })
    .click()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  expect(inputs(meerkat)).toEqual([keys(pane, ['esc'])])
})

test('shows the ⌘↩ hint only beside the list, not on a phone', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.idle.address, screen('idle-empty.txt'))
  await page.setViewportSize({ width: 1280, height: 800 })
  const panel = await openReply(page, meerkat, /idle-one/)
  await expect(panel.getByText('⌘↩ sends')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel.getByText('⌘↩ sends')).toBeHidden()
})

for (const width of [1280, 390]) {
  test(`box-drawing rules scroll instead of wrapping at ${String(width)}px`, async ({
    page,
    meerkat,
  }) => {
    meerkat.fake.setRead(agents.blocked.address, screen('permission-bash.txt'))
    await page.setViewportSize({ width, height: 844 })
    await openReply(page, meerkat, /blocked-one/)
    const output = page
      .getByRole('region', { name: /^Session / })
      .getByRole('region', { name: 'Output' })
    await expect(output).toContainText('touch made-by-bash.txt')
    const scrolls: unknown = await output.evaluate(
      (element) => element.scrollWidth > element.clientWidth
    )
    expect(scrolls).toBe(true)
    const pageFits: unknown = await page.evaluate(
      'document.documentElement.scrollWidth <= window.innerWidth'
    )
    expect(pageFits).toBe(true)
  })
}

const REQUEST_IN_VIEW = `(() => {
  const region = document.querySelector('.pane [role=region][aria-label=Output]')
  const pre = region?.querySelector('pre')
  const text = pre?.firstChild
  if (!region || !text || text.nodeType !== 3) return 'no output'
  const at = text.textContent.lastIndexOf('touch made-by-bash.txt')
  if (at < 0) return 'no request'
  const range = document.createRange()
  range.setStart(text, at)
  range.setEnd(text, at + 'touch made-by-bash.txt'.length)
  const line = range.getBoundingClientRect()
  const box = region.getBoundingClientRect()
  const answers = document.querySelector('.pane .answer-rows')
  if (!answers) return 'no answers'
  const inBox = line.top >= box.top && line.bottom <= box.bottom
  const aboveAnswers = line.bottom <= answers.getBoundingClientRect().top
  return inBox && aboveAnswers ? 'visible' : 'line ' + line.top + '-' + line.bottom + ' box ' + box.top + '-' + box.bottom
})()`

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const) {
  test(`the permission request is in view above the answers at ${String(width)}px`, async ({
    page,
    meerkat,
  }) => {
    meerkat.fake.setRead(agents.blocked.address, screen('permission-bash.txt'))
    await page.setViewportSize({ width, height })
    const panel = await openReply(page, meerkat, /blocked-one/)
    await expect(panel.getByRole('button', { name: 'Send "Yes"' })).toBeEnabled()
    expect(await page.evaluate(REQUEST_IN_VIEW)).toBe('visible')
    await panel.getByRole('button', { name: 'Send "Yes"' }).click()
    await expect(panel.getByRole('group', { name: 'Confirm reply' })).toBeVisible()
    expect(await page.evaluate(REQUEST_IN_VIEW)).toBe('visible')
  })
}

test('cancelling the confirm sends nothing', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.blocked.address, screen('permission-bash.txt'))
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /blocked-one/ }).click()
  const panel = page
    .getByRole('region', { name: /^Session / })
    .getByRole('region', { name: 'Reply' })
  await panel.getByRole('button', { name: 'Send "Yes"' }).click()
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await expect(panel.getByRole('group', { name: 'Confirm reply' })).toBeHidden()
  expect(inputs(meerkat)).toEqual([])
})

const FILLED = 'rgb(28, 28, 26)'
const OUTLINED = 'rgb(246, 246, 244)'

test('the confirm Send is the one filled button', async ({ page, meerkat }) => {
  meerkat.fake.setRead(agents.blocked.address, screen('permission-bash.txt'))
  await page.goto(meerkat.sessionsURL)
  await page.getByRole('button', { name: /blocked-one/ }).click()
  const panel = page
    .getByRole('region', { name: /^Session / })
    .getByRole('region', { name: 'Reply' })
  await panel.getByRole('button', { name: 'Send "Yes"' }).click()
  const confirm = panel.getByRole('group', { name: 'Confirm reply' })
  await expect(confirm.getByRole('button', { name: 'Send reply' })).toHaveCSS(
    'background-color',
    FILLED
  )
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toHaveCSS(
    'background-color',
    OUTLINED
  )
})

test('the text Send is filled while it can send and outlined once disabled', async ({
  page,
  meerkat,
}) => {
  meerkat.fake.setRead(agents.idle.address, screen('idle-empty.txt'))
  const panel = await openReply(page, meerkat, /idle-one/)
  const send = panel.getByRole('button', { name: 'Send reply' })
  await expect(send).toBeEnabled()
  await expect(send).toHaveCSS('background-color', FILLED)
  await meerkat.fake.stop()
  await expect(send).toBeDisabled({ timeout: 10_000 })
  await expect(send).toHaveCSS('background-color', OUTLINED)
})

test('picks a choice and the card leaves the reply state when the agent works again', async ({
  page,
  meerkat,
}) => {
  const pane = agents.asking.address
  meerkat.fake.setRead(pane, screen('choice-single.txt'))
  meerkat.fake.onInput(() => {
    meerkat.fake.setRead(pane, screen('idle-empty.txt'))
    meerkat.fake.pushStatus(pane, 'working')
  })
  const panel = await openReply(page, meerkat, /asking-one/)
  await expect(panel.getByText('Which color should the note use?')).toBeVisible()
  await expect(panel.getByRole('radio', { name: 'Red' })).toBeChecked()
  await panel.getByRole('button', { name: 'Send "Red"' }).click()
  await expect.poll(() => inputs(meerkat)).toEqual([keys(pane, ['1'])])
  await expect(page.getByRole('region', { name: 'Working' }).getByRole('button')).toContainText(
    'asking-one'
  )
  await expect(panel).toBeHidden()
})

test('types into "Type something"', async ({ page, meerkat }) => {
  const pane = agents.asking.address
  meerkat.fake.setRead(pane, screen('choice-single.txt'))
  const panel = await openReply(page, meerkat, /asking-one/)
  await panel.getByRole('radio', { name: 'Type something.' }).check()
  await panel.getByRole('textbox', { name: 'Your answer' }).fill('Green please')
  await panel.getByRole('button', { name: 'Send reply' }).click()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  expect(inputs(meerkat)).toEqual([
    keys(pane, ['3']),
    { method: 'terminal.send', params: { terminal: pane, text: 'Green please', force: true } },
  ])
})

test('sends "continue" to an idle session', async ({ page, meerkat }) => {
  const pane = agents.idle.address
  meerkat.fake.setRead(pane, screen('idle-empty.txt'))
  const panel = await openReply(page, meerkat, /idle-one/)
  await panel.getByRole('textbox', { name: 'Message' }).fill('continue')
  await panel.getByRole('button', { name: 'Send reply' }).click()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  expect(inputs(meerkat)).toEqual([
    { method: 'terminal.send', params: { terminal: pane, text: 'continue' } },
  ])
})

test('presses a key on an unrecognized screen after the confirm', async ({ page, meerkat }) => {
  const pane = agents.lost.address
  meerkat.fake.setRead(pane, screen('trust.txt'))
  const panel = await openReply(page, meerkat, /lost-one/)
  await expect(panel.getByText("Meerkat couldn't read this prompt")).toBeVisible()
  await panel.getByRole('group', { name: 'Keys' }).getByRole('button', { name: '2' }).click()
  expect(inputs(meerkat)).toEqual([])
  await panel
    .getByRole('group', { name: 'Confirm reply' })
    .getByRole('button', { name: 'Send reply' })
    .click()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  expect(inputs(meerkat)).toEqual([keys(pane, ['2'])])
})

test('a double click sends once', async ({ page, meerkat }) => {
  const pane = agents.asking.address
  meerkat.fake.setRead(pane, screen('choice-single.txt'))
  const panel = await openReply(page, meerkat, /asking-one/)
  await panel.getByRole('button', { name: 'Send "Red"' }).dblclick()
  await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
  await page.request.get(`${meerkat.baseURL}/api/sessions/${encodeURIComponent(pane)}/output`)
  expect(inputs(meerkat)).toEqual([keys(pane, ['1'])])
})

test('a changed prompt is shown and nothing is sent', async ({ page, meerkat }) => {
  const pane = agents.blocked.address
  meerkat.fake.setRead(pane, screen('permission-bash.txt'))
  const panel = await openReply(page, meerkat, /blocked-one/)
  const output = page
    .getByRole('region', { name: /^Session / })
    .getByRole('region', { name: 'Output' })
  await expect(output).toContainText('touch made-by-bash.txt')
  meerkat.fake.setRead(pane, screen('permission-edit.txt'))
  await panel.getByRole('radio', { name: 'No' }).check()
  await panel.getByRole('button', { name: 'Send "No"' }).click()
  await expect(panel.getByText('The prompt changed')).toBeVisible()
  await expect(output).toContainText('notes.txt')
  expect(inputs(meerkat)).toEqual([])
})

test('a page from another local port is refused by Meerkat and cannot send input', async ({
  page,
  meerkat,
}) => {
  const pane = agents.asking.address
  meerkat.fake.setRead(pane, screen('choice-single.txt'))
  await page.goto(meerkat.sessionsURL)
  const token = await page.locator('meta[name="meerkat-token"]').getAttribute('content')
  const output = await page.request.get(
    `${meerkat.baseURL}/api/sessions/${encodeURIComponent(pane)}/output`
  )
  const { prompt } = (await output.json()) as { prompt: { fingerprint: string } }
  const replyUrl = `${meerkat.baseURL}/api/sessions/${encodeURIComponent(pane)}/reply`
  const attack = (replyId: string) => ({
    replyId,
    fingerprint: prompt.fingerprint,
    action: { type: 'option', n: 1 },
  })
  const evilHtml = `<!doctype html><title>other</title><body><p id="out"></p><script>
const params = new URLSearchParams(location.search)
const target = params.get('target')
const token = params.get('token')
const json = fetch(target, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': token },
  body: params.get('jsonBody'),
}).then(() => 'json-answered', () => 'json-blocked')
const simple = fetch(target, {
  method: 'POST',
  mode: 'no-cors',
  headers: { 'Content-Type': 'text/plain' },
  body: params.get('simpleBody'),
}).then(() => 'simple-answered', () => 'simple-blocked')
Promise.all([json, simple]).then((results) => {
  document.getElementById('out').textContent = 'settled ' + results.join(' ')
})
</script>`
  const other: Server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(evilHtml)
  })
  try {
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    const { port } = other.address() as AddressInfo
    const evil = await page.context().newPage()
    const failed: string[] = []
    const answers: { method: string; status: number }[] = []
    evil.on('requestfailed', (request) => {
      if (request.url() === replyUrl) failed.push(request.method())
    })
    evil.on('response', (response) => {
      if (response.url() === replyUrl) {
        answers.push({ method: response.request().method(), status: response.status() })
      }
    })
    const cdp = await page.context().newCDPSession(evil)
    await cdp.send('Network.enable')
    cdp.on('Network.responseReceived', (event) => {
      if (event.type === 'Preflight' && event.response.url === replyUrl) {
        answers.push({ method: 'OPTIONS', status: event.response.status })
      }
    })
    const query = new URLSearchParams({
      target: replyUrl,
      token: token ?? '',
      jsonBody: JSON.stringify(attack('evil-json')),
      simpleBody: JSON.stringify(attack('evil-simple')),
    })
    await evil.goto(`http://127.0.0.1:${port}/?${query.toString()}`)
    await expect(evil.locator('#out')).toContainText('settled')
    await expect.poll(() => answers).toContainEqual({ method: 'POST', status: 403 })
    await expect.poll(() => answers).toContainEqual({ method: 'OPTIONS', status: 405 })
    await expect.poll(() => failed).toEqual(['POST'])
    expect(answers.filter((entry) => entry.method === 'POST')).toEqual([
      { method: 'POST', status: 403 },
    ])
    expect(inputs(meerkat)).toEqual([])
    await evil.close()

    const control = await page.evaluate(
      async ({ url, headerToken, body }) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': headerToken },
          body: JSON.stringify(body),
        })
        return response.status
      },
      { url: replyUrl, headerToken: token ?? '', body: attack(crypto.randomUUID()) }
    )
    expect(control).toBe(200)
    expect(inputs(meerkat)).toEqual([keys(pane, ['1'])])
  } finally {
    await new Promise<void>((resolve) => other.close(() => resolve()))
  }
})

test('every reply kind sends exactly the hc methods it needs', async ({ page, meerkat }) => {
  const { fake } = meerkat
  await page.goto(meerkat.sessionsURL)
  const flows: {
    pane: RegExp
    id: string
    read: string
    run: (panel: Locator) => Promise<void>
  }[] = [
    {
      pane: /asking-one/,
      id: agents.asking.address,
      read: 'choice-single.txt',
      run: async (panel) => {
        await panel.getByRole('radio', { name: 'Blue' }).check()
        await panel.getByRole('button', { name: 'Send "Blue"' }).click()
      },
    },
    {
      pane: /asking-one/,
      id: agents.asking.address,
      read: 'choice-single.txt',
      run: async (panel) => {
        await panel.getByRole('radio', { name: 'Type something.' }).check()
        await panel.getByRole('textbox', { name: 'Your answer' }).fill('Teal')
        await panel.getByRole('button', { name: 'Send reply' }).click()
      },
    },
    {
      pane: /idle-one/,
      id: agents.idle.address,
      read: 'idle-empty.txt',
      run: async (panel) => {
        await panel.getByRole('textbox', { name: 'Message' }).fill('go on')
        await panel.getByRole('button', { name: 'Send reply' }).click()
      },
    },
    {
      pane: /lost-one/,
      id: agents.lost.address,
      read: 'trust.txt',
      run: async (panel) => {
        await panel.getByRole('button', { name: 'Esc' }).click()
      },
    },
    {
      pane: /lost-one/,
      id: agents.lost.address,
      read: 'trust.txt',
      run: async (panel) => {
        await panel.getByRole('textbox', { name: 'Text to send' }).fill('hello')
        await panel.getByRole('button', { name: 'Send reply' }).click()
        await panel
          .getByRole('group', { name: 'Confirm reply' })
          .getByRole('button', { name: 'Send reply' })
          .click()
      },
    },
  ]
  const expected = [
    ['terminal.keys'],
    ['terminal.keys', 'terminal.send'],
    ['terminal.send'],
    ['terminal.keys'],
    ['terminal.send'],
  ]
  for (const [index, flow] of flows.entries()) {
    fake.setRead(flow.id, screen(flow.read))
    const before = inputs(meerkat).length
    await page.getByRole('button', { name: flow.pane }).click()
    const panel = page
      .getByRole('region', { name: /^Session / })
      .getByRole('region', { name: 'Reply' })
    await flow.run(panel)
    await expect(panel.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)
    expect(
      inputs(meerkat)
        .slice(before)
        .map((entry) => entry.method)
    ).toEqual(expected[index])
    await page.goto(meerkat.sessionsURL)
  }
  const methods = new Set(inputs(meerkat).map((entry) => entry.method))
  expect(methods).toEqual(REPLY_METHODS)
})
