import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'

afterEach(runCleanups)

describe('static files and fallback', () => {
  it('serves assets with a content type', async () => {
    const h = await harness()
    const reply = await get(h, '/assets/a.js')
    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toContain('text/javascript')
    expect(reply.body).toBe('export {}')
  })

  it('refuses traversal out of the static directory', async () => {
    const h = await harness()
    expect((await get(h, '/assets/../../package.json')).status).toBe(404)
    expect((await get(h, '/%2e%2e/package.json')).status).toBe(404)
    expect((await get(h, '/..%2fpackage.json')).status).toBe(404)
    expect((await get(h, '/%00.js')).status).toBe(404)
    expect((await get(h, '/%E0%A4%A')).status).toBe(400)
  })

  it('falls back to index.html for app routes but not files or the API', async () => {
    const h = await harness()
    const route = await get(h, '/some/route')
    expect(route.status).toBe(200)
    expect(route.body).toContain('<title>m</title>')
    expect((await get(h, '/missing.js')).status).toBe(404)
    const api = await get(h, '/api/nothing')
    expect(api.status).toBe(404)
    expect(api.headers['content-type']).toContain('application/json')
  })
})
