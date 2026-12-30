import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'
import type { TimelineView } from '../shared/timeline.js'

afterEach(runCleanups)

const TAILNET = '100.101.102.103'

const timeline: TimelineView = {
  since: '2026-11-30T12:00:00.000Z',
  lanes: [
    {
      repo: 'lynx',
      landings: [
        {
          id: '1',
          at: '2026-12-29T10:00:00Z',
          sha: 'abc',
          kind: 'pr_merge',
          url: 'https://github.com/hokita/lynx/commit/abc',
        },
      ],
      deploys: [],
      tasks: [{ date: '2026-12-29', title: 'Add search', status: 'done', open: false }],
    },
  ],
  sources: [{ source: 'github', state: 'ok', checkedAt: 5 }],
}

describe('GET /api/timeline', () => {
  it('returns the timeline as JSON', async () => {
    const h = await harness({ timeline })

    const reply = await get(h, '/api/timeline')

    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(JSON.parse(reply.body)).toEqual(timeline)
  })

  it('refuses other methods', async () => {
    const h = await harness({ timeline })

    expect((await get(h, '/api/timeline', { method: 'POST' })).status).toBe(405)
  })

  it('is served read-only on the tailnet listener', async () => {
    const h = await harness({ timeline, remoteHost: TAILNET })
    const host = `${TAILNET}:${h.port}`

    const reply = await get(h, '/api/timeline', { host })

    expect(reply.status).toBe(200)
    expect(JSON.parse(reply.body)).toEqual(timeline)
    expect((await get(h, '/api/timeline', { host, method: 'POST' })).status).toBe(403)
  })
})
