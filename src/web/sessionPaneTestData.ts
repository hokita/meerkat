import type { Card, Prompt } from '../shared/types'

export function card(overrides: Partial<Card> = {}): Card {
  return {
    address: 'p1',
    where: 'api / 2',
    name: 'refactor auth',
    repo: 'acme/api',
    title: null,
    status: 'working',
    since: 0,
    sinceIsLowerBound: false,
    progress: null,
    agent: 'claude-code',
    statusEpoch: 0,
    lastReply: null,
    question: null,
    ...overrides,
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

export function ok(text: string, truncated = false, prompt: Prompt = { kind: 'none' }): Response {
  return json({ text, truncated, prompt })
}
