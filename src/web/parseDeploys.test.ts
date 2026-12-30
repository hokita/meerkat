import { describe, expect, it } from 'vitest'
import type { DeployEntry, DeploysView } from '../shared/deploys'
import { parseDeploys } from './parseDeploys'

const entry: DeployEntry = {
  id: 'lynx:3',
  repo: 'lynx',
  target: 'Deploy',
  at: '2026-12-29T10:00:00Z',
  result: 'failed',
  url: 'https://github.com/hokita/lynx/actions/runs/3',
  commits: [
    {
      sha: 'abc',
      subject: 'Add search',
      at: '2026-12-29T09:00:00Z',
      url: 'https://github.com/hokita/lynx/commit/abc',
    },
  ],
  gap: 'no-earlier-deploy',
}

const view: DeploysView = {
  deploys: [entry],
  sources: [{ source: 'github', state: 'ok', checkedAt: 1 }],
}

describe('parseDeploys', () => {
  it('accepts a deploys view', () => {
    expect(parseDeploys(JSON.parse(JSON.stringify(view)))).toEqual(view)
  })

  it.each([
    ['not an object', 'nope'],
    ['no deploys list', { ...view, deploys: null }],
    ['an unknown result', { ...view, deploys: [{ ...entry, result: 'meh' }] }],
    ['an unknown gap', { ...view, deploys: [{ ...entry, gap: 'some' }] }],
    ['a commit without a subject', { ...view, deploys: [{ ...entry, commits: [{ sha: 'a' }] }] }],
    ['a bad source', { ...view, sources: [{ source: 'github', state: 'missing' }] }],
  ])('rejects %s', (_, body) => {
    expect(parseDeploys(body)).toBeNull()
  })
})
