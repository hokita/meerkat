import { describe, expect, it } from 'vitest'
import type { TimelineView } from '../shared/timeline'
import { parseTimeline } from './parseTimeline'

const view: TimelineView = {
  since: '2026-11-30T12:00:00.000Z',
  lanes: [
    {
      repo: 'lynx',
      landings: [{ id: '1', at: '2026-12-29T10:00:00Z', sha: 'abc', kind: 'pr_merge', url: 'u' }],
      deploys: [
        {
          id: '2',
          at: '2026-12-29T10:01:00Z',
          workflow: 'Deploy',
          result: 'failed',
          url: 'r',
          sha: 'abc',
        },
      ],
      tasks: [{ date: '2026-12-29', title: 'Add search', status: 'done', open: false }],
    },
    { repo: null, landings: [], deploys: [], tasks: [] },
  ],
  sources: [
    { source: 'tasks', state: 'ok', changedAt: 1 },
    { source: 'github', state: 'unreachable', error: 'lynx: HTTP 502', checkedAt: null },
  ],
}

describe('parseTimeline', () => {
  it('accepts a timeline view', () => {
    expect(parseTimeline(JSON.parse(JSON.stringify(view)))).toEqual(view)
  })

  it.each([
    ['not an object', 'nope'],
    ['no since', { ...view, since: 3 }],
    ['an unknown landing kind', laneWith({ landings: [{ ...landing(), kind: 'tag' }] })],
    ['an unknown deploy result', laneWith({ deploys: [{ ...deploy(), result: 'meh' }] })],
    ['a deploy without its commit', laneWith({ deploys: [{ ...deploy(), sha: null }] })],
    ['a task without open', laneWith({ tasks: [{ date: 'd', title: 't', status: 's' }] })],
    ['a bad source', { ...view, sources: [{ source: 'github', state: 'missing' }] }],
  ])('rejects %s', (_, body) => {
    expect(parseTimeline(body)).toBeNull()
  })
})

function landing() {
  return { id: '1', at: '2026-12-29T10:00:00Z', sha: 'abc', kind: 'push', url: 'u' }
}

function deploy() {
  return {
    id: '2',
    at: '2026-12-29T10:01:00Z',
    workflow: 'Deploy',
    result: 'success',
    url: 'r',
    sha: 'abc',
  }
}

function laneWith(parts: Record<string, unknown>) {
  return { ...view, lanes: [{ repo: 'lynx', landings: [], deploys: [], tasks: [], ...parts }] }
}
