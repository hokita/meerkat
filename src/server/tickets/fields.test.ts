import { describe, expect, it } from 'vitest'
import { parseNewTicket, parseTicketChange } from './fields.js'

describe('parseNewTicket', () => {
  it('fills defaults for a ticket with only a title', () => {
    expect(parseNewTicket({ title: '  Stage lanes  ' })).toEqual({
      ok: true,
      value: { title: 'Stage lanes', project: null, status: 'todo', session: null, link: null },
    })
  })

  it('takes every field', () => {
    const body = {
      title: 'Stage lanes',
      project: 'meerkat',
      status: 'review',
      session: 'meerkat-lanes',
      link: 'https://claude.ai/artifact/abc',
    }
    expect(parseNewTicket(body)).toEqual({ ok: true, value: body })
  })

  it.each(['pre-deploy', 'deploying'])('takes the landing lane %s', (status) => {
    expect(parseNewTicket({ title: 'Golden hour', status })).toMatchObject({
      ok: true,
      value: { status },
    })
    expect(parseTicketChange({ status })).toEqual({ ok: true, value: { status } })
  })

  it.each([
    [{}, 'title must be text'],
    [{ title: ' ' }, 'title must not be empty'],
    [{ title: 'x'.repeat(201) }, 'title must be at most 200 characters'],
    [
      { title: 'a', status: 'shipping' },
      'status must be one of todo, dev, test, review, pre-deploy, deploying, done',
    ],
    [{ title: 'a', project: 'my repo' }, 'project must be a repo name'],
    [{ title: 'a', session: 't7b; rm' }, 'session must be a worker name or address'],
    [{ title: 'a', link: 'http://example.com' }, 'link must be an https URL'],
    [{ title: 'a', link: 'not a url' }, 'link must be an https URL'],
    [{ title: 'a', due: '2027-01-01' }, 'unknown field due'],
    ['title', 'body must be an object'],
  ])('refuses %j', (body, error) => {
    expect(parseNewTicket(body)).toEqual({ ok: false, error })
  })
})

describe('parseTicketChange', () => {
  it('takes only the fields given and lets optional ones be cleared', () => {
    expect(parseTicketChange({ status: 'test', link: null })).toEqual({
      ok: true,
      value: { status: 'test', link: null },
    })
  })

  it('refuses an empty change and a null title', () => {
    expect(parseTicketChange({})).toEqual({ ok: false, error: 'nothing to change' })
    expect(parseTicketChange({ title: null })).toEqual({ ok: false, error: 'title must be text' })
  })
})
