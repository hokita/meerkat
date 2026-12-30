import { describe, expect, it } from 'vitest'
import type { Deploy, Landing, TaskMark, TimelineLane } from '../shared/timeline'
import { binsFor, eventsIn, laneBins, localDay } from './timelineBins'

const at = (day: number, hour = 12, minute = 0): number =>
  new Date(2026, 11, day, hour, minute).getTime()
const NOW = at(30, 15, 20)

function landing(id: string, ms: number): Landing {
  return { id, at: new Date(ms).toISOString(), sha: id, kind: 'push', url: `u/${id}` }
}

function deploy(id: string, ms: number, result: Deploy['result']): Deploy {
  return { id, at: new Date(ms).toISOString(), workflow: 'Deploy', result, url: `r/${id}`, sha: id }
}

function task(date: string, status: string, open: boolean, title = date): TaskMark {
  return { date, title, status, open }
}

function lane(parts: Partial<TimelineLane>): TimelineLane {
  return { repo: 'lynx', landings: [], deploys: [], tasks: [], ...parts }
}

describe('binsFor', () => {
  it('splits today into 24 hours from local midnight', () => {
    const bins = binsFor('today', NOW)

    expect(bins).toHaveLength(24)
    expect(bins[0]).toEqual({ start: at(30, 0), end: at(30, 1), day: '2026-12-30', hour: 0 })
    expect(bins[23]?.hour).toBe(23)
  })

  it('splits 7 and 30 days into local days ending today', () => {
    const week = binsFor('7d', NOW)
    const month = binsFor('30d', NOW)

    expect(week.map((bin) => bin.day)).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
    ])
    expect(week[0]).toMatchObject({ start: at(24, 0), end: at(25, 0), hour: null })
    expect(month).toHaveLength(30)
    expect(month[0]?.day).toBe('2026-12-01')
  })
})

describe('localDay', () => {
  it('names the local calendar day', () => {
    expect(localDay(at(1, 0, 5))).toBe('2026-12-01')
  })
})

describe('laneBins', () => {
  it('counts landings per bin and ignores those outside the range', () => {
    const counted = laneBins(
      lane({
        landings: [
          landing('a', at(30, 9)),
          landing('b', at(30, 9, 40)),
          landing('c', at(30, 11)),
          landing('old', at(29, 23)),
        ],
      }),
      binsFor('today', NOW),
      NOW
    )

    expect(counted.landings[9]).toBe(2)
    expect(counted.landings[11]).toBe(1)
    expect(counted.landings.reduce((sum, n) => sum + n, 0)).toBe(3)
  })

  it('marks a bin failed if any deploy failed, else running, else success', () => {
    const counted = laneBins(
      lane({
        deploys: [
          deploy('1', at(28), 'success'),
          deploy('2', at(28, 13), 'failed'),
          deploy('3', at(29), 'success'),
          deploy('4', at(29, 13), 'running'),
          deploy('5', at(30), 'success'),
        ],
      }),
      binsFor('7d', NOW),
      NOW
    )

    expect(counted.deploys).toEqual([
      'none',
      'none',
      'none',
      'none',
      'failed',
      'running',
      'success',
    ])
  })

  it('counts finished tasks on their day and spans open tasks up to now', () => {
    const counted = laneBins(
      lane({
        tasks: [
          task('2026-12-29', 'done', false),
          task('2026-12-29', 'done', false),
          task('2026-12-27', 'running', true, 'search'),
          task('2026-11-01', 'blocked', true, 'old'),
        ],
      }),
      binsFor('7d', NOW),
      NOW
    )

    expect(counted.finished).toEqual([0, 0, 0, 0, 0, 2, 0])
    expect(counted.spans.map(({ task: t, from, to }) => [t.title, from, to])).toEqual([
      ['search', 3, 6],
      ['old', 0, 6],
    ])
  })

  it('spans open tasks across today up to the current hour and counts no finished ones', () => {
    const counted = laneBins(
      lane({ tasks: [task('2026-12-30', 'done', false), task('2026-12-28', 'running', true)] }),
      binsFor('today', NOW),
      NOW
    )

    expect(counted.finished.every((n) => n === 0)).toBe(true)
    expect(counted.spans.map(({ from, to }) => [from, to])).toEqual([[0, 15]])
  })
})

describe('eventsIn', () => {
  it('lists a bin’s landings and deploys newest first, and the tasks of its day', () => {
    const bin = binsFor('today', NOW)[9]
    if (bin === undefined) throw new Error('no 9:00 bin')
    const events = eventsIn(
      lane({
        landings: [
          landing('a', at(30, 9, 5)),
          landing('b', at(30, 9, 50)),
          landing('c', at(30, 10)),
        ],
        deploys: [deploy('1', at(30, 9, 30), 'success')],
        tasks: [
          task('2026-12-30', 'done', false, 'today done'),
          task('2026-12-29', 'done', false, 'yesterday'),
          task('2026-12-28', 'running', true, 'still going'),
        ],
      }),
      bin
    )

    expect(events.landings.map((l) => l.id)).toEqual(['b', 'a'])
    expect(events.deploys.map((d) => d.id)).toEqual(['1'])
    expect(events.tasks.map((t) => t.title)).toEqual(['still going', 'today done'])
  })
})
