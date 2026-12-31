import { describe, expect, it } from 'vitest'
import type { Deploy } from '../../shared/timeline.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { Commit } from '../timeline/github-history.js'
import { buildDeploys } from './build.js'

const HOUR = 60 * 60 * 1000
const START = Date.parse('2026-12-30T00:00:00Z')

function commit(sha: string, parents: string[], hour: number): Commit {
  return {
    sha,
    parents,
    subject: `Subject ${sha}`,
    at: new Date(START + hour * HOUR).toISOString(),
    url: `https://github.com/hokita/lynx/commit/${sha}`,
  }
}

function deploy(
  id: string,
  sha: string,
  hour: number,
  result: Deploy['result'] = 'success',
  workflow = 'Deploy'
): Deploy {
  return {
    id,
    at: new Date(START + hour * HOUR).toISOString(),
    workflow,
    result,
    url: `https://github.com/hokita/lynx/actions/runs/${id}`,
    sha,
  }
}

function events(commits: Commit[], deploys: Deploy[]): RepoEvents {
  return { landings: [], commits, deploys, pending: [], passed: [], failed: [] }
}

const LINE = [commit('c1', ['c0'], 1), commit('c2', ['c1'], 2), commit('c3', ['c2'], 3)]

function shipped(repos: Record<string, RepoEvents>) {
  return Object.fromEntries(
    buildDeploys(new Map(Object.entries(repos))).map((entry) => [
      entry.id,
      { shas: entry.commits.map((c) => c.sha), gap: entry.gap },
    ])
  )
}

describe('buildDeploys', () => {
  it('lists the commits since the previous successful deploy of the target, newest first', () => {
    const entries = buildDeploys(
      new Map([['lynx', events(LINE, [deploy('1', 'c1', 1.5), deploy('2', 'c3', 3.5)])]])
    )

    expect(entries).toEqual([
      {
        id: 'lynx:2',
        repo: 'lynx',
        target: 'Deploy',
        at: '2026-12-30T03:30:00.000Z',
        result: 'success',
        url: 'https://github.com/hokita/lynx/actions/runs/2',
        commits: [
          {
            sha: 'c3',
            subject: 'Subject c3',
            at: '2026-12-30T03:00:00.000Z',
            url: 'https://github.com/hokita/lynx/commit/c3',
          },
          {
            sha: 'c2',
            subject: 'Subject c2',
            at: '2026-12-30T02:00:00.000Z',
            url: 'https://github.com/hokita/lynx/commit/c2',
          },
        ],
        gap: 'none',
      },
      expect.objectContaining({ id: 'lynx:1' }),
    ])
  })

  it('shows only the deployed commit when the target has no earlier successful deploy', () => {
    expect(shipped({ lynx: events(LINE, [deploy('1', 'c2', 2.5)]) })).toEqual({
      'lynx:1': { shas: ['c2'], gap: 'no-earlier-deploy' },
    })
  })

  it('counts from the last success past failed and running deploys', () => {
    const deploys = [
      deploy('1', 'c1', 1.5),
      deploy('2', 'c2', 2.5, 'failed'),
      deploy('3', 'c3', 3.5, 'running'),
    ]

    expect(shipped({ lynx: events(LINE, deploys) })).toMatchObject({
      'lynx:2': { shas: ['c2'], gap: 'none' },
      'lynx:3': { shas: ['c3', 'c2'], gap: 'none' },
    })
  })

  it('lists nothing for a redeploy of the same commit', () => {
    const deploys = [deploy('1', 'c3', 3.5), deploy('2', 'c3', 4)]

    expect(shipped({ lynx: events(LINE, deploys) })['lynx:2']).toEqual({
      shas: [],
      gap: 'none',
    })
  })

  it('includes the branch commits a merge commit brings in', () => {
    const commits = [
      commit('c1', ['c0'], 1),
      commit('b1', ['c1'], 2),
      commit('c2', ['c1'], 3),
      commit('m', ['c2', 'b1'], 4),
    ]
    const deploys = [deploy('1', 'c2', 3.5), deploy('2', 'm', 4.5)]

    expect(shipped({ lynx: events(commits, deploys) })['lynx:2']).toEqual({
      shas: ['m', 'b1'],
      gap: 'none',
    })
  })

  it('says commits are missing when the range reaches a commit it does not hold', () => {
    const commits = [commit('c1', ['c0'], 1), commit('c3', ['c2'], 3)]
    const deploys = [deploy('1', 'c1', 1.5), deploy('2', 'c3', 3.5)]

    expect(shipped({ lynx: events(commits, deploys) })['lynx:2']).toEqual({
      shas: ['c3'],
      gap: 'missing-commits',
    })
  })

  it('matches targets case-insensitively and keeps other targets apart', () => {
    const deploys = [
      deploy('1', 'c1', 1.5, 'success', 'Deploy Frontend'),
      deploy('2', 'c2', 2.5, 'success', 'Deploy backend'),
      deploy('3', 'c3', 3.5, 'success', 'Deploy frontend'),
    ]

    expect(shipped({ lynx: events(LINE, deploys) })).toMatchObject({
      'lynx:2': { shas: ['c2'], gap: 'no-earlier-deploy' },
      'lynx:3': { shas: ['c3', 'c2'], gap: 'none' },
    })
  })

  it('lists deploys of every repo newest first', () => {
    const entries = buildDeploys(
      new Map([
        ['lynx', events(LINE, [deploy('1', 'c1', 1.5), deploy('3', 'c3', 3.5)])],
        ['corgi', events(LINE, [deploy('2', 'c2', 2.5)])],
      ])
    )

    expect(entries.map((entry) => entry.id)).toEqual(['lynx:3', 'corgi:2', 'lynx:1'])
  })

  it('shows only the deployed commit when it does not hold the base commit', () => {
    const commits = [commit('c2', ['c1'], 2), commit('c3', ['c2'], 3)]
    const deploys = [deploy('1', 'c1', 1.5), deploy('2', 'c3', 3.5)]

    expect(shipped({ lynx: events(commits, deploys) })['lynx:2']).toEqual({
      shas: ['c3'],
      gap: 'missing-commits',
    })
  })

  it('lists no commits when it does not hold the deployed commit', () => {
    expect(shipped({ lynx: events([], [deploy('1', 'c9', 1)]) })).toEqual({
      'lynx:1': { shas: [], gap: 'missing-commits' },
    })
  })
})
