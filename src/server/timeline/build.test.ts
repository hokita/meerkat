import { describe, expect, it } from 'vitest'
import type { Deploy, Landing } from '../../shared/timeline.js'
import type { TaskRow } from '../projects/tasks.js'
import type { RepoEvents } from './github-events.js'
import { buildTimeline } from './build.js'

const NOW = Date.parse('2026-12-30T12:00:00Z')

function landing(id: string, at: string): Landing {
  return { id, at, sha: id, kind: 'push', url: `u/${id}` }
}

function deploy(id: string, at: string): Deploy {
  return { id, at, workflow: 'Deploy', result: 'success', url: `r/${id}`, sha: id }
}

function task(date: string, repos: string[], status: string, title = `${date} task`): TaskRow {
  return { date, workers: [], repos, task: title, status, pulls: [], plans: [] }
}

function events(entries: Record<string, Partial<RepoEvents>>): Map<string, RepoEvents> {
  return new Map(
    Object.entries(entries).map(([name, value]) => [
      name,
      { landings: [], deploys: [], commits: [], pending: [], passed: [], failed: [], ...value },
    ])
  )
}

describe('buildTimeline', () => {
  it('gives each repo with landings or deploys a lane', () => {
    const built = buildTimeline({
      tasks: [],
      events: events({
        lynx: { landings: [landing('1', '2026-12-29T10:00:00Z')] },
        fox: { deploys: [deploy('2', '2026-12-28T10:00:00Z')] },
        quiet: {},
      }),
      now: NOW,
    })

    expect(built.since).toBe('2026-11-30T12:00:00.000Z')
    expect(built.lanes).toEqual([
      { repo: 'lynx', landings: [landing('1', '2026-12-29T10:00:00Z')], deploys: [], tasks: [] },
      { repo: 'fox', landings: [], deploys: [deploy('2', '2026-12-28T10:00:00Z')], tasks: [] },
    ])
  })

  it('puts a task in each repo it names, and tasks without a repo in General last', () => {
    const built = buildTimeline({
      tasks: [
        task('2026-12-29', ['lynx', 'fox'], 'done', 'Bump deps'),
        task('2026-12-30', [], 'running', 'Sort the inbox'),
      ],
      events: new Map(),
      now: NOW,
    })

    expect(built.lanes.map((lane) => [lane.repo, lane.tasks.map((t) => t.title)])).toEqual([
      ['fox', ['Bump deps']],
      ['lynx', ['Bump deps']],
      [null, ['Sort the inbox']],
    ])
  })

  it('marks running, blocked, waiting, queued and planned tasks as open', () => {
    const statuses = ['running', 'blocked', 'waiting for user', 'queued', 'planned', 'done']
    const built = buildTimeline({
      tasks: statuses.map((status) => task('2026-12-29', ['lynx'], status)),
      events: new Map(),
      now: NOW,
    })

    expect(built.lanes[0]?.tasks.map((t) => [t.status, t.open])).toEqual([
      ['running', true],
      ['blocked', true],
      ['waiting for user', true],
      ['queued', true],
      ['planned', true],
      ['done', false],
    ])
  })

  it('drops undated tasks and finished tasks older than 30 days, keeping old open ones', () => {
    const built = buildTimeline({
      tasks: [
        task('—', ['lynx'], 'running'),
        task('2026-10-01', ['lynx'], 'done', 'old done'),
        task('2026-10-02', ['lynx'], 'blocked', 'old blocked'),
        task('2026-12-01', ['lynx'], 'done', 'recent done'),
      ],
      events: new Map(),
      now: NOW,
    })

    expect(built.lanes[0]?.tasks.map((t) => t.title)).toEqual(['old blocked', 'recent done'])
  })

  it('orders lanes by their latest event', () => {
    const built = buildTimeline({
      tasks: [task('2026-12-30', ['owl'], 'done')],
      events: events({
        lynx: { landings: [landing('1', '2026-12-28T10:00:00Z')] },
        fox: { deploys: [deploy('2', '2026-12-29T10:00:00Z')] },
      }),
      now: NOW,
    })

    expect(built.lanes.map((lane) => lane.repo)).toEqual(['owl', 'fox', 'lynx'])
  })
})
