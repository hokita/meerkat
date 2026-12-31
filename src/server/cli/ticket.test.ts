import { afterEach, describe, expect, it } from 'vitest'
import { harness, runCleanups, type Harness } from '../../../test-support/http-harness.js'
import { runCli } from './run.js'

afterEach(runCleanups)

async function cli(h: Harness | null, args: string[], token: string | null = h?.token ?? null) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(args, {
    port: h?.port ?? 1,
    readToken: async () => token,
    tokenPath: '/state/token',
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err }
}

describe('meerkat ticket', () => {
  it('adds a ticket and prints its id', async () => {
    const h = await harness()

    const added = await cli(h, [
      'ticket',
      'add',
      'Stage lanes',
      '--project',
      'meerkat',
      '--session',
      't7b',
      '--link',
      'https://claude.ai/artifact/X',
      '--status',
      'dev',
    ])

    expect(added).toEqual({ code: 0, out: ['k1'], err: [] })
    expect(h.tickets.current()).toMatchObject({
      tickets: [
        {
          title: 'Stage lanes',
          project: 'meerkat',
          session: 't7b',
          link: 'https://claude.ai/artifact/X',
          status: 'dev',
        },
      ],
    })
  })

  it('moves, lists and removes tickets', async () => {
    const h = await harness()
    await cli(h, ['ticket', 'add', 'Stage lanes', '--project', 'meerkat'])
    await cli(h, ['ticket', 'add', 'Second'])

    const moved = await cli(h, ['ticket', 'move', 'k1', 'pre-deploy'])
    const listed = await cli(h, ['ticket', 'list'])
    const removed = await cli(h, ['ticket', 'rm', 'k2'])

    expect(moved).toEqual({ code: 0, out: ['k1 pre-deploy'], err: [] })
    expect(listed.out).toEqual([
      'k1  pre-deploy  meerkat  -  Stage lanes',
      'k2  todo  -  -  Second',
    ])
    expect(removed).toEqual({ code: 0, out: ['removed k2'], err: [] })
  })

  it('says what the server refused and exits 1', async () => {
    const h = await harness()

    expect(await cli(h, ['ticket', 'move', 'k9', 'done'])).toEqual({
      code: 1,
      out: [],
      err: ['meerkat: no ticket k9'],
    })
    expect(await cli(h, ['ticket', 'add', 'x', '--status', 'shipping'])).toEqual({
      code: 1,
      out: [],
      err: ['meerkat: status must be one of todo, dev, test, review, pre-deploy, deploying, done'],
    })
  })

  it('explains a missing token and a stopped Meerkat', async () => {
    const h = await harness()

    expect(await cli(h, ['ticket', 'add', 'x'], null)).toMatchObject({
      code: 1,
      err: ['meerkat: no token at /state/token; start Meerkat first'],
    })
    expect(await cli(null, ['ticket', 'list'])).toMatchObject({
      code: 1,
      err: ['meerkat: Meerkat is not running on localhost:1'],
    })
  })

  it.each([
    [[]],
    [['ticket']],
    [['ticket', 'add']],
    [['ticket', 'move', 'k1']],
    [['ticket', 'add', 'x', '--due', 'tomorrow']],
    [['ticket', 'add', 'x', '--project']],
    [['deploy']],
  ])('prints usage for %j and exits 2', async (args) => {
    const result = await cli(null, args)
    expect(result.code).toBe(2)
    expect(result.err[0]).toMatch(/^usage: meerkat ticket /)
    expect(result.err[1]).toBe(
      '       meerkat ticket move <id> <todo|dev|test|review|pre-deploy|deploying|done>'
    )
  })
})
