import { describe, expect, it } from 'vitest'
import { createTimelineSource, repoListing } from './source.js'
import {
  commit,
  DAY,
  deploy,
  landing,
  MINUTE,
  NO_EVENTS,
  repo,
  setup,
  START,
} from './source-fixture.js'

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

  it('reads a watched repo every 15 seconds even when GitHub shows no new push', async () => {
    const t = setup([repo('lynx', START - DAY)])
    await t.source.refresh()
    t.watch(['lynx'])

    t.advance(10 * 1000)
    await t.source.refresh()
    t.advance(5 * 1000)
    await t.source.refresh()
    t.watch([])
    t.advance(15 * 1000)
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent'])
  })

  it('reads a repo with an unfinished run every 15 seconds', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', { commits: [commit('c1', START - DAY)], pending: ['c1'] })
    await t.source.refresh()

    t.advance(15 * 1000)
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent'])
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
      watched: () => new Set(),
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
