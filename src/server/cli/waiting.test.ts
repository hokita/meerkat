import { afterEach, describe, expect, it } from 'vitest'
import { harness, runCleanups, type Harness } from '../../../test-support/http-harness.js'
import { runCli } from './run.js'

afterEach(runCleanups)

async function cli(h: Harness | null, args: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(args, {
    port: h?.port ?? 1,
    readToken: async () => h?.token ?? null,
    tokenPath: '/state/token',
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err }
}

describe('meerkat waiting', () => {
  it('adds an item with every field and prints its number', async () => {
    const h = await harness()
    await cli(h, ['ticket', 'add', 'Lanes'])

    const added = await cli(h, [
      'waiting',
      'add',
      'Pick a host',
      '--project',
      'gecko',
      '--ticket',
      'k1',
      '--option',
      'Cloud Run',
      '--option',
      'Fly',
      '--recommendation',
      'Cloud Run',
      '--impact',
      'Deploy waits',
      '--detail',
      'Steps',
      '--link',
      'https://claude.ai/artifact/X',
      '--since',
      '2026-12-29',
      '--n',
      '30',
    ])

    expect(added).toEqual({ code: 0, out: ['30'], err: [] })
    expect(h.waiting.current().items).toMatchObject([
      {
        n: 30,
        title: 'Pick a host',
        project: 'gecko',
        ticket: 'k1',
        options: ['Cloud Run', 'Fly'],
        recommendation: 'Cloud Run',
        impact: 'Deploy waits',
        detail: 'Steps',
        link: 'https://claude.ai/artifact/X',
        since: '2026-12-29',
      },
    ])
  })

  it('marks an action with no options apart from options nobody recorded', async () => {
    const h = await harness()

    await cli(h, ['waiting', 'add', 'Sign in', '--no-options'])
    await cli(h, ['waiting', 'add', 'Decide'])

    expect(h.waiting.current().items.map((item) => item.options)).toEqual([[], null])
  })

  it('updates, clears, closes, lists and moves the next number', async () => {
    const h = await harness()
    await cli(h, ['waiting', 'add', 'One', '--project', 'gecko', '--impact', 'x'])
    await cli(h, ['waiting', 'add', 'Two'])

    const updated = await cli(h, ['waiting', 'update', '1', '--impact', '', '--option', 'A'])
    const closed = await cli(h, ['waiting', 'close', '2'])
    const open = await cli(h, ['waiting', 'list'])
    const all = await cli(h, ['waiting', 'list', '--all'])
    const moved = await cli(h, ['waiting', 'next', '82'])
    const fresh = await cli(h, ['waiting', 'add', 'Three'])

    expect(updated).toEqual({ code: 0, out: ['1 updated'], err: [] })
    expect(h.waiting.current().items[0]).toMatchObject({ impact: null, options: ['A'] })
    expect(closed).toEqual({ code: 0, out: ['2 closed'], err: [] })
    expect(open.out).toEqual(['1  gecko  -  One'])
    expect(all.out).toEqual(['1  gecko  -  One', '2  -  -  Two  (closed)'])
    expect(moved).toEqual({ code: 0, out: ['next 82'], err: [] })
    expect(fresh.out).toEqual(['82'])
  })

  it('shows on the ticket list which tickets need you', async () => {
    const h = await harness()
    await cli(h, ['ticket', 'add', 'Lanes', '--project', 'meerkat'])
    await cli(h, ['waiting', 'add', 'Pick', '--ticket', 'k1'])

    expect((await cli(h, ['ticket', 'list'])).out).toEqual([
      'k1  todo  meerkat  -  Lanes  needs you 1',
    ])
  })

  it('says what the server refused and exits 1', async () => {
    const h = await harness()
    await cli(h, ['waiting', 'add', 'One', '--n', '30'])

    expect(await cli(h, ['waiting', 'close', '9'])).toEqual({
      code: 1,
      out: [],
      err: ['meerkat: no waiting item 9'],
    })
    expect(await cli(h, ['waiting', 'add', 'Old', '--n', '3'])).toMatchObject({
      code: 1,
      err: ['meerkat: numbers below 31 are taken'],
    })
    expect(await cli(h, ['waiting', 'add', 'x', '--ticket', 'k4'])).toMatchObject({
      code: 1,
      err: ['meerkat: no ticket k4'],
    })
  })

  it.each([
    [['waiting']],
    [['waiting', 'add']],
    [['waiting', 'close', 'k1']],
    [['waiting', 'close']],
    [['waiting', 'next', '0']],
    [['waiting', 'list', '--open']],
    [['waiting', 'update', '1', '--since', '2026-12-01']],
    [['waiting', 'add', 'x', '--n', 'seven']],
    [['waiting', 'add', 'x', '--option']],
  ])('prints usage for %j and exits 2', async (args) => {
    const result = await cli(null, args)
    expect(result.code).toBe(2)
    expect(result.err).toContainEqual(expect.stringMatching(/^ {7}meerkat waiting add /))
  })
})
