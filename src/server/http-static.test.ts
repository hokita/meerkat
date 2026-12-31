import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'

afterEach(runCleanups)

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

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

describe('app icon files', () => {
  const TAILNET = '100.101.102.103'

  async function withIconFiles(remoteHost?: string) {
    const h = await harness({ remoteHost })
    const dir = join(h.staticParent, 'public')
    await writeFile(join(dir, 'apple-touch-icon.png'), PNG_SIGNATURE)
    await writeFile(join(dir, 'manifest.webmanifest'), '{"name":"Meerkat"}')
    const host = remoteHost === undefined ? undefined : `${remoteHost}:${h.port}`
    return { h, host }
  }

  it.each([
    ['the local listener', undefined],
    ['the read-only tailnet listener', TAILNET],
  ])('serves the icon and the manifest on %s', async (_, remoteHost) => {
    const { h, host } = await withIconFiles(remoteHost)

    const icon = await get(h, '/apple-touch-icon.png', { host })
    const manifest = await get(h, '/manifest.webmanifest', { host })

    expect(icon.status).toBe(200)
    expect(icon.headers['content-type']).toBe('image/png')
    expect(manifest.status).toBe(200)
    expect(manifest.headers['content-type']).toBe('application/manifest+json; charset=utf-8')
    expect(manifest.body).toBe('{"name":"Meerkat"}')
  })

  it('keeps the tailnet listener closed to the full API', async () => {
    const { h, host } = await withIconFiles(TAILNET)

    expect((await get(h, '/api/sessions', { host })).status).toBe(403)
    expect((await get(h, '/manifest.webmanifest', { host, method: 'POST' })).status).toBe(405)
  })
})
