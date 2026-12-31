import { describe, expect, it } from 'vitest'
import { commit, DAY, deploy, MINUTE, repo, setup, START } from './source-fixture.js'

describe('createTimelineSource reads of commits', () => {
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

  it('takes the run outcome of a re-read commit and keeps those of commits not re-read', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('new', START - MINUTE), commit('old', START - 2 * DAY)],
      passed: ['new', 'old'],
    })
    await t.source.refresh()

    t.advance(2 * MINUTE)
    t.setRepos([repo('lynx', START + MINUTE)])
    t.answer('hokita/lynx', {
      commits: [commit('new', START - MINUTE), commit('old', START - 2 * DAY)],
      failed: ['new'],
    })
    await t.source.refresh()
    const reread = t.eventsOf('lynx')
    t.advance(2 * MINUTE)
    t.setRepos([repo('lynx', START + 3 * MINUTE)])
    t.answer('hokita/lynx', { commits: [commit('new', START - MINUTE)], pending: ['new'] })
    await t.source.refresh()

    expect(reread).toMatchObject({ passed: [], failed: ['new'] })
    expect(t.eventsOf('lynx')).toMatchObject({ pending: ['new'], passed: [], failed: [] })
  })

  it('keeps the outcome of a commit a recent read does not reach', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      commits: [commit('new', START - MINUTE), commit('old', START - 2 * DAY)],
      passed: ['old'],
    })
    await t.source.refresh()

    t.advance(2 * MINUTE)
    t.setRepos([repo('lynx', START + MINUTE)])
    t.answer('hokita/lynx', { commits: [commit('new', START - MINUTE)] })
    await t.source.refresh()

    expect(t.calls.map(([, read]) => read)).toEqual(['full', 'recent'])
    expect(t.eventsOf('lynx')).toMatchObject({ passed: ['old'] })
  })
})
