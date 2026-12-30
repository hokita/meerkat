import { describe, expect, it } from 'vitest'
import type { Deploy, Landing } from '../../shared/timeline.js'
import type { FetchWindow, RepoEvents } from './github-events.js'
import { createTimelineSource, type RepoPush } from './source.js'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const START = Date.parse('2026-12-30T12:00:00Z')

function landing(id: string, at: number): Landing {
  return { id, at: new Date(at).toISOString(), sha: id, kind: 'push', url: `u/${id}` }
}

function deploy(id: string, at: number, result: Deploy['result'] = 'success'): Deploy {
  return { id, at: new Date(at).toISOString(), workflow: 'Deploy', result, url: `r/${id}` }
}

function repo(name: string, pushedAt: number | null): RepoPush {
  return {
    name,
    fullName: `hokita/${name}`,
    pushedAt: pushedAt === null ? null : new Date(pushedAt).toISOString(),
  }
}

function setup(initial: RepoPush[] | null) {
  let now = START
  let repos = initial
  const calls: [string, FetchWindow][] = []
  const answers = new Map<string, RepoEvents | Error>()
  const source = createTimelineSource({
    repos: () => repos,
    now: () => now,
    fetchEvents: async (fullName, window) => {
      calls.push([fullName, window])
      const answer = answers.get(fullName) ?? { landings: [], deploys: [] }
      if (answer instanceof Error) throw answer
      return answer
    },
  })
  return {
    source,
    calls,
    answer: (fullName: string, events: RepoEvents | Error) => answers.set(fullName, events),
    advance: (ms: number) => {
      now += ms
    },
    setRepos: (next: RepoPush[]) => {
      repos = next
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

    expect(t.calls).toEqual([['hokita/lynx', 'month']])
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
      ['hokita/lynx', 'month'],
      ['hokita/lynx', 'day'],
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
    t.answer('hokita/lynx', { landings: [], deploys: [deploy('7', START - DAY, 'running')] })
    await t.source.refresh()

    t.advance(60 * MINUTE)
    await t.source.refresh()

    expect(t.calls).toEqual([
      ['hokita/lynx', 'month'],
      ['hokita/lynx', 'day'],
    ])
  })

  it('fetches 30 days again when the last fetch is a day old', async () => {
    const t = setup([repo('lynx', START - DAY)])
    await t.source.refresh()

    t.advance(DAY)
    t.setRepos([repo('lynx', START + DAY - 5 * MINUTE)])
    await t.source.refresh()

    expect(t.calls.at(-1)).toEqual(['hokita/lynx', 'month'])
  })

  it('drops events older than 30 days', async () => {
    const t = setup([repo('lynx', START - DAY)])
    t.answer('hokita/lynx', {
      landings: [landing('new', START - DAY), landing('old', START - 31 * DAY)],
      deploys: [deploy('old', START - 31 * DAY)],
    })

    await t.source.refresh()

    expect(t.eventsOf('lynx')).toEqual({ landings: [landing('new', START - DAY)], deploys: [] })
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
    expect(t.calls.at(-1)).toEqual(['hokita/lynx', 'day'])
    expect(t.source.current()).toMatchObject({ state: 'ok', checkedAt: START + 12 * MINUTE })
    expect(t.eventsOf('lynx')?.landings.map((l) => l.id)).toEqual(['2', '1'])
  })

  it('does not start a second refresh while one is running', async () => {
    let release = (): void => {}
    let fetches = 0
    const source = createTimelineSource({
      repos: () => [repo('lynx', START - DAY)],
      now: () => START,
      fetchEvents: () => {
        fetches += 1
        return new Promise((resolve) => {
          release = () => resolve({ landings: [], deploys: [] })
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
