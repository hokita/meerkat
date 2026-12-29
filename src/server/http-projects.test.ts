import { afterEach, describe, expect, it } from 'vitest'
import { get, harness, runCleanups } from '../../test-support/http-harness.js'
import type { ProjectsView } from '../shared/projects.js'

afterEach(runCleanups)

const projects: ProjectsView = {
  waiting: [
    { n: 3, text: 'Pick one', repo: 'lynx', task: null, pr: null, plan: null, since: null },
  ],
  lanes: [],
  quiet: [],
  herdr: 'connected',
  sources: [{ source: 'tasks', state: 'ok', checkedAt: 5 }],
}

describe('GET /api/projects', () => {
  it('returns the projects view as JSON', async () => {
    const h = await harness({ projects })

    const reply = await get(h, '/api/projects')

    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(JSON.parse(reply.body)).toEqual(projects)
  })

  it('refuses a foreign Host header', async () => {
    const h = await harness({ projects })

    expect((await get(h, '/api/projects', { host: 'evil.example:80' })).status).toBe(421)
  })

  it('refuses other methods', async () => {
    const h = await harness({ projects })

    expect((await get(h, '/api/projects', { method: 'POST' })).status).toBe(405)
  })
})
