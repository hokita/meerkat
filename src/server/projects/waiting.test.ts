import { describe, expect, it } from 'vitest'
import { parseWaiting } from './waiting.js'

describe('parseWaiting', () => {
  it('reads required and optional fields, sorted by number', () => {
    const result = parseWaiting(
      JSON.stringify({
        items: [
          {
            n: 30,
            text: 'Check the new level on the phone',
            repo: 'lynx',
            task: 'lynx-level',
            pr: 'https://github.com/hokita/lynx/pull/3',
            plan: 'https://claude.ai/artifact/Xy12',
            since: '2026-12-20',
          },
          { n: 3, text: 'Issue the API token' },
        ],
      })
    )

    expect(result).toEqual({
      ok: true,
      value: [
        {
          n: 3,
          text: 'Issue the API token',
          repo: null,
          task: null,
          pr: null,
          plan: null,
          since: null,
        },
        {
          n: 30,
          text: 'Check the new level on the phone',
          repo: 'lynx',
          task: 'lynx-level',
          pr: 'https://github.com/hokita/lynx/pull/3',
          plan: 'https://claude.ai/artifact/Xy12',
          since: '2026-12-20',
        },
      ],
    })
  })

  it('ignores fields it does not know', () => {
    const result = parseWaiting(
      JSON.stringify({ updated: 'x', items: [{ n: 1, text: 'a', extra: 2 }] })
    )

    expect(result.ok).toBe(true)
  })

  it('refuses text that is not JSON', () => {
    expect(parseWaiting('{ items: ')).toMatchObject({ ok: false })
  })

  it.each([
    ['no items array', { list: [] }, 'items must be a list'],
    [
      'a number that is not a positive whole number',
      { items: [{ n: 0, text: 'a' }] },
      'item 1: n must be a positive whole number',
    ],
    ['empty text', { items: [{ n: 1, text: ' ' }] }, 'item 1: text must not be empty'],
    [
      'an optional field of the wrong type',
      { items: [{ n: 1, text: 'a', repo: 5 }] },
      'item 1: repo must be text',
    ],
    [
      'a repeated number',
      {
        items: [
          { n: 4, text: 'a' },
          { n: 4, text: 'b' },
        ],
      },
      'number 4 is used twice',
    ],
  ])('refuses %s', (_name, body, error) => {
    expect(parseWaiting(JSON.stringify(body))).toEqual({ ok: false, error })
  })
})
