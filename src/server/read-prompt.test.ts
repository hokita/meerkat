import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Card } from '../shared/types.js'
import type { HcClient } from './hc/client.js'
import { readPrompt } from './read-prompt.js'

function screen(name: string): string {
  return readFileSync(new URL(`../../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function card(status: Card['status'], agent: string | null = 'claude-code'): Card {
  return {
    address: 't7',
    where: 'repo / 1',
    name: null,
    repo: 'repo',
    title: null,
    status,
    since: 1,
    sinceIsLowerBound: false,
    progress: null,
    agent,
    statusEpoch: 3,
    lastReply: null,
    question: null,
  }
}

type Responder = (params: Record<string, unknown>) => string

function readLine(text: string, why: string | null = null): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 'x',
    result: { text, complete: why === null, how: why === null ? 'history' : 'screen', why },
  })
}

function errorLine(kind: string): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 'x',
    error: { code: -32000, message: kind, data: { kind } },
  })
}

function setup(current: Card | undefined, respond: Responder) {
  const calls: Record<string, unknown>[] = []
  const client: HcClient = {
    request(_method, params) {
      const p = params as Record<string, unknown>
      calls.push(p)
      return Promise.resolve(respond(p))
    },
    subscribe() {
      throw new Error('unused')
    },
  }
  const holder = { card: current }
  const supervisor = { card: () => holder.card }
  return { opts: { client, supervisor }, calls, holder }
}

function moved(status: Card['status'], change: Partial<Card> = {}): Card {
  return { ...card(status), statusEpoch: 4, ...change }
}

describe('readPrompt', () => {
  it('returns gone without reading when there is no card', async () => {
    const { opts, calls } = setup(undefined, () => readLine(''))
    expect(await readPrompt(opts, 't7')).toBe('gone')
    expect(calls).toEqual([])
  })

  it('returns gone when hc no longer knows the terminal', async () => {
    const { opts } = setup(card('blocked'), () => errorLine('not_found'))
    expect(await readPrompt(opts, 't7')).toBe('gone')
  })

  it('recognizes a permission prompt from a 120-line read with a fingerprint', async () => {
    const { opts, calls } = setup(card('blocked'), () => readLine(screen('permission-bash.txt')))
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    expect(result.prompt.kind).toBe('permission')
    expect(result.prompt.kind === 'permission' && result.prompt.fingerprint).toMatch(
      /^[0-9a-f]{64}$/
    )
    expect(result.text.split('\n').length).toBeLessThanOrEqual(40)
    expect(calls).toEqual([{ terminal: 't7', lines: 120 }])
  })

  it('keeps the whole permission request when it starts above the last 40 lines', async () => {
    const lines = screen('permission-bash.txt').split('\n')
    const at = lines.indexOf(' touch made-by-bash.txt')
    const more = Array.from({ length: 44 }, (_, n) => ` echo line ${String(n + 1)}`)
    const long = [...lines.slice(0, at + 1), ...more, ...lines.slice(at + 1)].join('\n')
    const { opts } = setup(card('blocked'), () => readLine(long))
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    const request = result.prompt.kind === 'permission' ? result.prompt.request : ''
    expect(request).toContain('touch made-by-bash.txt')
    expect(request).toContain('echo line 44')
    const shown = result.text.split('\n')
    expect(shown).toContain(' touch made-by-bash.txt')
    expect(shown).toContain(' Bash command')
    expect(shown).toContain(' Esc to cancel · Tab to amend')
    expect(shown).not.toContain('  Creating empty file made-by-bash.txt')
    expect(result.truncated).toBe(true)
  })

  it('returns none for a working card', async () => {
    const { opts } = setup(card('working'), () => readLine(screen('permission-bash.txt')))
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    expect(result.prompt).toEqual({ kind: 'none' })
  })

  it('recognizes a dialog from a screen-only read and flags it truncated', async () => {
    const { opts, calls } = setup(card('blocked'), () =>
      readLine(screen('permission-bash.txt'), 'blocked')
    )
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    expect(result.prompt.kind).toBe('permission')
    expect(result.truncated).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('propagates a read failure', async () => {
    const { opts } = setup(card('blocked'), () => errorLine('unavailable'))
    await expect(readPrompt(opts, 't7')).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('reads text in an idle box as unrecognized with a single read', async () => {
    const { opts, calls } = setup(card('idle'), () => readLine(screen('idle-placeholder.txt')))
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    expect(result.prompt.kind).toBe('unrecognized')
    expect(calls).toHaveLength(1)
  })

  it('returns the last 40 lines and flags truncation when there are more', async () => {
    const text = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n')
    const { opts } = setup(card('idle'), () => readLine(text))
    const result = await readPrompt(opts, 't7')
    if (typeof result === 'string') throw new Error(result)
    const lines = result.text.split('\n')
    expect(lines).toHaveLength(40)
    expect(lines.at(-1)).toBe('line 99')
    expect(result.truncated).toBe(true)
  })

  it('answers changed when the status epoch moves during the screen read', async () => {
    const { opts, holder } = setup(card('blocked'), () => {
      holder.card = moved('working')
      return readLine(screen('permission-bash.txt'))
    })
    expect(await readPrompt(opts, 't7')).toBe('changed')
  })

  it('answers gone when the card disappears during the screen read', async () => {
    const { opts, holder } = setup(card('blocked'), () => {
      holder.card = undefined
      return readLine(screen('permission-bash.txt'))
    })
    expect(await readPrompt(opts, 't7')).toBe('gone')
  })
})
