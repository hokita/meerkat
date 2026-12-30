import { describe, expect, it } from 'vitest'
import type { Deploy, Landing } from '../../shared/timeline.js'
import type { Read, RepoEvents } from './github-events.js'
import type { Commit } from './github-history.js'
import { createTimelineSource, repoListing, type RepoListing, type RepoPush } from './source.js'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const START = Date.parse('2026-12-30T12:00:00Z')

function landing(id: string, at: number): Landing {
  return { id, at: new Date(at).toISOString(), sha: id, kind: 'push', url: `u/${id}` }
}

function deploy(id: string, at: number, result: Deploy['result'] = 'success'): Deploy {
  return { id, at: new Date(at).toISOString(), workflow: 'Deploy', result, url: `r/${id}`, sha: id }
}

function commit(sha: string, at: number): Commit {
  return { sha, parents: [], subject: sha, at: new Date(at).toISOString(), url: `c/${sha}` }
}

const NO_EVENTS: RepoEvents = { landings: [], deploys: [], commits: [], pending: [] }

function repo(name: string, pushedAt: number | null): RepoPush {
  return {
    name,
    fullName: `hokita/${name}`,
    pushedAt: pushedAt === null ? null : new Date(pushedAt).toISOString(),
  }
}

function setup(initial: RepoPush[] | null) {
  let now = START
  let repos: RepoListing = initial === null ? { state: 'loading' } : { state: 'ok', repos: initial }
  const calls: [string, Read][] = []
  const answers = new Map<string, RepoEvents | Error>()
  const source = createTimelineSource({
    repos: () => repos,
    now: () => now,
    fetchEvents: async (fullName, read) => {
      calls.push([fullName, read])
      const answer = answers.get(fullName) ?? NO_EVENTS
      if (answer instanceof Error) throw answer
      return answer
    },
  })
  return {
    source,
    calls,
    answer: (fullName: string, events: Partial<RepoEvents> | Error) =>
      answers.set(fullName, events instanceof Error ? events : { ...NO_EVENTS, ...events }),
    advance: (ms: number) => {
      now += ms
    },
    setRepos: (next: RepoPush[]) => {
      repos = { state: 'ok', repos: next }
    },
    failRepos: (error: string) => {
      repos = { state: 'unreachable', error, repos: null }
    },
    eventsOf: (name: string) => {
      const reading = source.current()
      return reading.events.get(name)
    },
  }
}

describe('createTimelineSource', () => {
  it('stays loading until the repo list is known', async () => {
    const t = setup(null)

    await t.source.refresh()

    expect(t.source.current().state).toBe('loading')
    expect(t.calls).toEqual([])
  })

  it('fetches 30 days for each repo pushed in the last 30 days', async () => {
    const t = setup([repo('lynx', START - DAY), repo('old', START - 40 * DAY), repo('x', null)])
    t.answer('hokita/lynx', { landings: [landing('1', START - DAY)], deploys: [] })

    await t.source.refresh()

    expect(t.calls).toEqual([['hokita/lynx', 'full']])
    expect(t.source.current()).toMatchObject({ state: 'ok', checkedAt: START })
    expect(t.eventsOf('lynx')?.landings.map((l) => l.id)).toEqual(['1'])
  })

  it('leaves a quiet repo alone after its first fetch', async () => {
    const t = setup([repo('lynx', START - DAY)])
    await t.source.refresh()

    t.advance(60 * MINUTE)
    await t.source.refresh()

    expect(t.calls).toHaveLength(1)
  })

  it('fetches the last day again after a push and merges it by id', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      landings: [landing('1', START - DAY)],
      deploys: [deploy('7', START - DAY, 'running')],
    })
    await t.source.refresh()

    t.advance(30 * MINUTE)
    t.setRepos([repo('lynx', START + 29 * MINUTE)])
    t.answer('hokita/lynx', {
      landings: [landing('2', START + 29 * MINUTE)],
      deploys: [deploy('7', START - DAY, 'success')],
    })
    await t.source.refresh()

    expect(t.calls).toEqual([
      ['hokita/lynx', 'full'],
      ['hokita/lynx', 'recent'],
    ])
    expect(t.eventsOf('lynx')?.landings.map((l) => l.id)).toEqual(['2', '1'])
    expect(t.eventsOf('lynx')?.deploys).toEqual([deploy('7', START - DAY, 'success')])
  })

  it('waits two minutes between fetches of the same repo', async () => {
    const t = setup([repo('lynx', START - MINUTE)])
    await t.source.refresh()

    t.advance(MINUTE)
    await t.source.refresh()
    t.advance(MINUTE)
    await t.source.refresh()

    expect(t.calls).toHaveLength(2)
  })

  it('keeps fetching for 15 minutes after a push so new deploy runs show', async () => {
    const t = setup([repo('lynx', START)])
    await t.source.refresh()

    for (let i = 0; i < 10; i += 1) {
      t.advance(2 * MINUTE)
      await t.source.refresh()
    }

    expect(t.calls).toHaveLength(8)
  })

  it('keeps fetching while a deploy is running', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', { landings: [], deploys: [deploy('7', START - 3 * DAY, 'running')] })
    await t.source.refresh()

    t.advance(60 * MINUTE)
    await t.source.refresh()

    expect(t.calls).toEqual([
      ['hokita/lynx', 'full'],
      ['hokita/lynx', 'recent'],
    ])
  })

  it('keeps fetching while a run on main is unfinished, and stops once it is done', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', { commits: [commit('c1', START - DAY)], pending: ['c1'] })
    await t.source.refresh()

    t.advance(60 * MINUTE)
    t.answer('hokita/lynx', { commits: [commit('c1', START - DAY)], pending: [] })
    await t.source.refresh()
    t.advance(60 * MINUTE)
    await t.source.refresh()

    expect(t.calls).toEqual([
      ['hokita/lynx', 'full'],
      ['hokita/lynx', 'recent'],
    ])
  })

  it('merges commits by SHA and drops those older than 30 days', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('b', START - 2 * DAY), commit('old', START - 31 * DAY)],
    })
    await t.source.refresh()

    t.advance(30 * MINUTE)
    t.setRepos([repo('lynx', START + 29 * MINUTE)])
    t.answer('hokita/lynx', { commits: [commit('c', START + 29 * MINUTE)] })
    await t.source.refresh()

    expect(t.eventsOf('lynx')?.commits.map((c) => c.sha)).toEqual(['c', 'b'])
  })

  it('drops a cached deploy of a commit that a newer read lists without it', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('7', START - DAY / 2), commit('6', START - 5 * DAY)],
      deploys: [deploy('7', START - DAY / 2, 'running'), deploy('6', START - 5 * DAY)],
    })
    await t.source.refresh()

    t.advance(60 * MINUTE)
    t.answer('hokita/lynx', { commits: [commit('7', START - DAY / 2)], deploys: [] })
    await t.source.refresh()

    expect(t.eventsOf('lynx')?.deploys.map((d) => d.id)).toEqual(['6'])
  })

  it('reads in full again when a recent read misses the commit of a running deploy', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('new', START - MINUTE), commit('old', START - 2 * DAY)],
      deploys: [{ ...deploy('9', START - 2 * DAY, 'running'), sha: 'old' }],
    })
    await t.source.refresh()

    t.advance(2 * MINUTE)
    t.answer('hokita/lynx', { commits: [commit('new', START - MINUTE)] })
    await t.source.refresh()
    t.advance(2 * MINUTE)
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent', 'full'])
  })

  it('keeps a pending run that a recent read does not reach, and reads in full for it', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('new', START - MINUTE), commit('old', START - 2 * DAY)],
      pending: ['old'],
    })
    await t.source.refresh()

    t.advance(2 * MINUTE)
    t.answer('hokita/lynx', { commits: [commit('new', START - MINUTE)] })
    await t.source.refresh()
    const afterRecent = t.eventsOf('lynx')?.pending
    t.advance(2 * MINUTE)
    await t.source.refresh()

    expect(afterRecent).toEqual(['old'])
    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent', 'full'])
  })

  it('drops commits, deploys and pending runs that a 30-day read no longer finds', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('gone', START - MINUTE)],
      deploys: [{ ...deploy('9', START - MINUTE, 'running'), sha: 'gone' }],
      pending: ['gone'],
    })
    await t.source.refresh()

    t.advance(DAY)
    t.answer('hokita/lynx', { commits: [commit('kept', START - 2 * MINUTE)] })
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'full'])
    expect(t.eventsOf('lynx')).toMatchObject({
      commits: [commit('kept', START - 2 * MINUTE)],
      deploys: [],
      pending: [],
    })
  })

  it('keeps an old commit while a recent deploy or an unfinished run points at it', async () => {
    const t = setup([repo('lynx', START - MINUTE)])
    t.answer('hokita/lynx', {
      commits: [commit('ancient', START - 40 * DAY), commit('deployed', START - 35 * DAY)],
      deploys: [{ ...deploy('9', START - MINUTE), sha: 'deployed' }],
      pending: ['ancient'],
    })
    await t.source.refresh()

    t.advance(2 * MINUTE)
    await t.source.refresh()

    expect(t.eventsOf('lynx')).toMatchObject({
      commits: [commit('deployed', START - 35 * DAY), commit('ancient', START - 40 * DAY)],
      pending: ['ancient'],
    })
  })

  it('keeps a recent deploy of an older commit that a short read does not cover', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('old', START - 2 * DAY)],
      deploys: [{ ...deploy('9', START - 60 * MINUTE), sha: 'old' }],
    })
    await t.source.refresh()

    t.advance(30 * MINUTE)
    t.setRepos([repo('lynx', START + 29 * MINUTE)])
    t.answer('hokita/lynx', {})
    await t.source.refresh()

    expect(t.calls[1]).toEqual(['hokita/lynx', 'recent'])
    expect(t.eventsOf('lynx')?.deploys.map((d) => d.id)).toEqual(['9'])
  })

  it('reads in full again when a recent read does not reach the cached commits', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', { commits: [commit('a', START - 2 * DAY)] })
    await t.source.refresh()

    t.advance(30 * MINUTE)
    t.setRepos([repo('lynx', START + 29 * MINUTE)])
    t.answer('hokita/lynx', { commits: [commit('z', START + 29 * MINUTE)] })
    await t.source.refresh()
    t.advance(2 * MINUTE)
    t.answer('hokita/lynx', {
      commits: [commit('z', START + 29 * MINUTE), commit('a', START - 2 * DAY)],
    })
    await t.source.refresh()
    t.advance(2 * MINUTE)
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent', 'full', 'recent'])
  })

  it('reports GitHub unreachable when the repo list could not be read', async () => {
    const t = setup(null)
    t.failRepos('gh: not logged in')

    await t.source.refresh()

    expect(t.source.current()).toEqual({
      state: 'unreachable',
      events: new Map(),
      error: 'gh: not logged in',
      checkedAt: null,
    })
    expect(t.calls).toEqual([])
  })

  it('fetches 30 days again when the last fetch is a day old', async () => {
    const t = setup([repo('lynx', START - DAY)])
    await t.source.refresh()

    t.advance(DAY)
    t.setRepos([repo('lynx', START + DAY - 5 * MINUTE)])
    await t.source.refresh()

    expect(t.calls.at(-1)).toEqual(['hokita/lynx', 'full'])
  })

  it('drops events older than 30 days', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      landings: [landing('new', START - DAY), landing('old', START - 31 * DAY)],
      deploys: [deploy('old', START - 31 * DAY)],
    })

    await t.source.refresh()

    expect(t.eventsOf('lynx')).toEqual({ ...NO_EVENTS, landings: [landing('new', START - DAY)] })
  })

  it('keeps the last data of a repo whose fetch fails and retries it later', async () => {
    const t = setup([repo('lynx', START - DAY), repo('fox', START - DAY)])
    t.answer('hokita/lynx', { landings: [landing('1', START - DAY)], deploys: [] })
    await t.source.refresh()

    t.advance(10 * MINUTE)
    t.setRepos([repo('lynx', START + 9 * MINUTE), repo('fox', START - DAY)])
    t.answer('hokita/lynx', new Error('HTTP 502'))
    await t.source.refresh()

    expect(t.source.current()).toMatchObject({
      state: 'unreachable',
      error: 'lynx: HTTP 502',
      checkedAt: START,
    })
    expect(t.eventsOf('lynx')?.landings.map((l) => l.id)).toEqual(['1'])

    t.advance(2 * MINUTE)
    t.answer('hokita/lynx', { landings: [landing('2', START + 9 * MINUTE)], deploys: [] })
    await t.source.refresh()
    expect(t.calls.at(-1)).toEqual(['hokita/lynx', 'recent'])
    expect(t.source.current()).toMatchObject({ state: 'ok', checkedAt: START + 12 * MINUTE })
    expect(t.eventsOf('lynx')?.landings.map((l) => l.id)).toEqual(['2', '1'])
  })

  it('retries a failed read after the post-push window has closed', async () => {
    const t = setup([repo('lynx', START)])
    await t.source.refresh()
    t.advance(14 * MINUTE)
    t.answer('hokita/lynx', new Error('HTTP 502'))
    await t.source.refresh()

    t.advance(6 * MINUTE)
    t.answer('hokita/lynx', { landings: [], deploys: [] })
    await t.source.refresh()

    expect(t.calls).toHaveLength(3)
    expect(t.source.current().state).toBe('ok')
  })

  it('stops reporting a failed repo once it is no longer read', async () => {
    const t = setup([repo('lynx', START - DAY), repo('fox', START - DAY)])
    t.answer('hokita/fox', new Error('HTTP 404'))
    await t.source.refresh()
    expect(t.source.current().state).toBe('unreachable')

    t.advance(10 * MINUTE)
    t.setRepos([repo('lynx', START - DAY)])
    await t.source.refresh()

    expect(t.source.current()).toMatchObject({ state: 'ok', checkedAt: START + 10 * MINUTE })
  })

  it('forgets a running deploy once it is older than 30 days', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', { landings: [], deploys: [deploy('7', START - 29 * DAY, 'running')] })
    await t.source.refresh()

    t.advance(2 * DAY)
    t.setRepos([repo('lynx', START - DAY)])
    await t.source.refresh()

    expect(t.calls).toHaveLength(1)
    expect(t.eventsOf('lynx')).toEqual(NO_EVENTS)
  })

  it('does not start a second refresh while one is running', async () => {
    let release = (): void => {}
    let fetches = 0
    const source = createTimelineSource({
      repos: () => ({ state: 'ok', repos: [repo('lynx', START - DAY)] }),
      now: () => START,
      fetchEvents: () => {
        fetches += 1
        return new Promise((resolve) => {
          release = () => resolve(NO_EVENTS)
        })
      },
    })

    const first = source.refresh()
    await source.refresh()
    release()
    await first

    expect(fetches).toBe(1)
  })
})

describe('repoListing', () => {
  const lynx = repo('lynx', START)

  it('follows the GitHub reading, keeping the last repos when GitHub fails', () => {
    expect(repoListing({ state: 'loading' })).toEqual({ state: 'loading' })
    expect(repoListing({ state: 'ok', value: { repos: [lynx], pulls: [] }, checkedAt: 1 })).toEqual(
      { state: 'ok', repos: [lynx] }
    )
    expect(
      repoListing({ state: 'unreachable', error: 'HTTP 502', value: null, checkedAt: null })
    ).toEqual({ state: 'unreachable', error: 'HTTP 502', repos: null })
    expect(
      repoListing({
        state: 'unreachable',
        error: 'HTTP 502',
        value: { repos: [lynx], pulls: [] },
        checkedAt: 1,
      })
    ).toEqual({ state: 'unreachable', error: 'HTTP 502', repos: [lynx] })
  })
})
