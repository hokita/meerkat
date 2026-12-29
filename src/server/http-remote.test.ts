import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

async function remote() {
  const h = await harness({ remoteHost: TAILNET })
  return { h, host: `${TAILNET}:${h.port}` }
}

describe('the read-only tailnet listener', () => {
  it('serves the page without a token and marked read-only', async () => {
    const { h, host } = await remote()

    const page = await get(h, '/', { host })

    expect(page.status).toBe(200)
    expect(page.body).toContain('<meta name="meerkat-token" content=""')
    expect(page.body).toContain('<meta name="meerkat-access" content="read-only"')
  })

  it('answers only to its tailnet address', async () => {
    const { h } = await remote()

    expect((await get(h, '/')).status).toBe(421)
  })

  it('serves the projects view', async () => {
    const { h, host } = await remote()

    expect((await get(h, '/api/projects', { host })).status).toBe(200)
  })

  it.each(['/api/events', '/api/sessions/t11/output'])('refuses %s', async (path) => {
    const { h, host } = await remote()

    const reply = await get(h, path, { host })

    expect(reply.status).toBe(403)
    expect(reply.body).not.toContain('hello')
  })

  it('refuses replies', async () => {
    const { h, host } = await remote()

    const reply = await get(h, '/api/sessions/t11/reply', {
      method: 'POST',
      host,
      headers: { 'Content-Type': 'application/json', Origin: `http://${host}` },
      body: '{}',
    })

    expect(reply.status).toBe(403)
  })
})

describe('the local listener', () => {
  it('marks the page as full access and refuses the tailnet Host', async () => {
    const h = await harness()

    expect((await get(h, '/')).body).toContain('<meta name="meerkat-access" content="full"')
    expect((await get(h, '/', { host: `${TAILNET}:${h.port}` })).status).toBe(421)
  })
})
