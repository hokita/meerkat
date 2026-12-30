import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'
import type { DeploysView } from '../shared/deploys.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

const deploys: DeploysView = {
  deploys: [
    {
      id: 'gecko:3',
      repo: 'gecko',
      target: 'Deploy',
      at: '2026-12-29T10:00:00Z',
      result: 'success',
      url: 'https://github.com/hokita/gecko/actions/runs/3',
      commits: [
        {
          sha: 'abc',
          subject: 'Add search',
          at: '2026-12-29T09:00:00Z',
          url: 'https://github.com/hokita/gecko/commit/abc',
        },
      ],
      gap: 'none',
    },
  ],
  sources: [{ source: 'github', state: 'ok', checkedAt: 5 }],
}

describe('GET /api/deploys', () => {
  it('returns the deploys as JSON', async () => {
    const h = await harness({ deploys })

    const reply = await get(h, '/api/deploys')

    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(JSON.parse(reply.body)).toEqual(deploys)
  })

  it('refuses other methods', async () => {
    const h = await harness({ deploys })

    expect((await get(h, '/api/deploys', { method: 'POST' })).status).toBe(405)
  })

  it('is served read-only on the tailnet listener, commit subjects included', async () => {
    const h = await harness({ deploys, remoteHost: TAILNET })
    const host = `${TAILNET}:${h.port}`

    const reply = await get(h, '/api/deploys', { host })

    expect(reply.status).toBe(200)
    expect(JSON.parse(reply.body)).toEqual(deploys)
    expect((await get(h, '/api/deploys', { host, method: 'POST' })).status).toBe(403)
  })
})
