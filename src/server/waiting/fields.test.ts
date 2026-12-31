import { describe, expect, it } from 'vitest'
import { parseNewWaiting, parseWaitingChange } from './fields.js'

const EMPTY = {
  project: null,
  options: null,
  recommendation: null,
  impact: null,
  detail: null,
  ticket: null,
  link: null,
}

describe('parseNewWaiting', () => {
  it('leaves every field but the title unrecorded', () => {
    expect(parseNewWaiting({ title: '  Pick a host  ' })).toEqual({
      ok: true,
      value: { fields: { title: 'Pick a host', ...EMPTY }, since: null, n: null },
    })
  })

  it('takes every field, a number and a start date', () => {
    const fields = {
      title: 'Pick a host',
      project: 'gecko',
      options: ['Cloud Run', 'Fly'],
      recommendation: 'Cloud Run: same as pigeon',
      impact: 'Deploy waits',
      detail: 'Steps',
      ticket: 'k12',
      link: 'https://claude.ai/artifact/abc',
    }
    expect(parseNewWaiting({ ...fields, n: 30, since: '2026-12-29' })).toEqual({
      ok: true,
      value: { fields, since: '2026-12-29', n: 30 },
    })
  })

  it('keeps an empty option list apart from an unrecorded one', () => {
    expect(parseNewWaiting({ title: 'Sign in', options: [] })).toMatchObject({
      ok: true,
      value: { fields: { options: [] } },
    })
  })

  it.each([
    [{}, 'title must be text'],
    [{ title: 'x'.repeat(301) }, 'title must be at most 300 characters'],
    [{ title: 'a', options: 'one' }, 'options must be a list of up to 6'],
    [
      { title: 'a', options: ['1', '2', '3', '4', '5', '6', '7'] },
      'options must be a list of up to 6',
    ],
    [{ title: 'a', options: [' '] }, 'option must not be empty'],
    [
      { title: 'a', recommendation: 'x'.repeat(501) },
      'recommendation must be at most 500 characters',
    ],
    [{ title: 'a', impact: 7 }, 'impact must be text'],
    [{ title: 'a', detail: 'x'.repeat(2001) }, 'detail must be at most 2000 characters'],
    [{ title: 'a', ticket: 't5j' }, 'ticket must be a ticket id like k12'],
    [{ title: 'a', link: 'http://x.dev' }, 'link must be an https URL'],
    [{ title: 'a', n: 0 }, 'n must be a positive whole number'],
    [{ title: 'a', since: '2026-13-01' }, 'since must be a date like 2026-12-31'],
    [{ title: 'a', status: 'closed' }, 'unknown field status'],
  ])('refuses %j', (body, error) => {
    expect(parseNewWaiting(body)).toEqual({ ok: false, error })
  })
})

describe('parseWaitingChange', () => {
  it('changes only the fields given and clears with null', () => {
    expect(parseWaitingChange({ impact: 'Blocks deploy', ticket: null })).toEqual({
      ok: true,
      value: { impact: 'Blocks deploy', ticket: null },
    })
  })

  it('closes and reopens', () => {
    expect(parseWaitingChange({ status: 'closed' })).toEqual({
      ok: true,
      value: { status: 'closed' },
    })
  })

  it.each([
    [{}, 'nothing to change'],
    [{ title: null }, 'title must be text'],
    [{ status: 'done' }, 'status must be open or closed'],
    [{ n: 4 }, 'unknown field n'],
  ])('refuses %j', (body, error) => {
    expect(parseWaitingChange(body)).toEqual({ ok: false, error })
  })
})
