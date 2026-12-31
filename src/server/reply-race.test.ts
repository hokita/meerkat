import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Card, Prompt } from '../shared/types.js'
import type { HcClient } from './hc/client.js'
import type { ReplySender } from './hc/reply-sender.js'
import { readPrompt } from './read-prompt.js'
import { createReplyMemory, handleReply, type ReplyDeps } from './reply.js'

const PANE = 't7'

function screen(name: string): string {
  return readFileSync(new URL(`../../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function card(status: Card['status'], statusEpoch: number): Card {
  return {
    address: PANE,
    where: 'repo / 1',
    name: null,
    repo: 'repo',
    title: null,
    status,
    since: 1,
    sinceIsLowerBound: false,
    progress: null,
    agent: 'claude-code',
    statusEpoch,
    lastReply: null,
    question: null,
  }
}

function readLine(text: string): string {
  return JSON.stringify({
    id: 'x',
    jsonrpc: '2.0',
    result: { text, complete: true, how: 'history', why: null },
  })
}

type Screens = (holder: { card: Card | undefined }) => string

function setup(start: Card, screens: Screens) {
  const holder: { card: Card | undefined } = { card: start }
  const sent: unknown[] = []
  let race = false
  const client: HcClient = {
    request() {
      return Promise.resolve(screens(race ? holder : { card: holder.card }))
    },
    subscribe() {
      throw new Error('unused')
    },
  }
  const opts = { client, supervisor: { card: () => holder.card } }
  const record = (call: unknown) => {
    sent.push(call)
    return Promise.resolve()
  }
  const sender: ReplySender = {
    send: (address, text, force) => record(['send', address, text, force]),
    keys: (address, keys) => record(['keys', address, [...keys]]),
  }
  const deps: ReplyDeps = {
    supervisor: {
      current: () => ({
        herdr: 'connected',
        board: { waiting: [], done: [], working: [], idle: [] },
        workers: [],
      }),
      recordReply: () => undefined,
      markSent: () => undefined,
      refreshProgress: () => undefined,
    },
    read: (address) => readPrompt(opts, address),
    sender,
    memory: createReplyMemory(() => 0),
  }
  async function shown(): Promise<Prompt> {
    const read = await readPrompt(opts, PANE)
    if (typeof read === 'string') throw new Error(read)
    race = true
    return read.prompt
  }
  return { deps, sent, shown }
}

function fingerprintOf(prompt: Prompt): string {
  if (prompt.kind === 'none') throw new Error('not waiting')
  return prompt.fingerprint
}

describe('handleReply when the card moves on during the fresh read', () => {
  it('refuses without sending when blocked turns working during the screen read', async () => {
    const t = setup(card('blocked', 1), (holder) => {
      holder.card = card('working', 2)
      return readLine(screen('permission-bash.txt'))
    })
    const fingerprint = fingerprintOf(await t.shown())
    const result = await handleReply(t.deps, PANE, {
      replyId: 'reply-0001',
      fingerprint,
      action: { type: 'option', n: 1 },
    })
    expect(result).toEqual({ status: 409, body: { error: 'session_changed' } })
    expect(t.sent).toEqual([])
  })

  it('refuses without sending when idle turns done during the screen read', async () => {
    const t = setup(card('idle', 1), (holder) => {
      holder.card = card('done', 2)
      return readLine(screen('idle-empty.txt'))
    })
    const prompt = await t.shown()
    expect(prompt.kind).toBe('idle')
    const result = await handleReply(t.deps, PANE, {
      replyId: 'reply-0002',
      fingerprint: fingerprintOf(prompt),
      action: { type: 'prompt', text: 'hello' },
    })
    expect(result).toEqual({ status: 409, body: { error: 'session_changed' } })
    expect(t.sent).toEqual([])
  })
})
