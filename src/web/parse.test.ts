import { describe, expect, it } from 'vitest'
import type { BoardView } from '../shared/types'
import { parseBoardView, parseConnection, parseOutput, parsePrompt } from './parse'
import { card } from './sessionPaneTestData'

describe('parseBoardView', () => {
  const board: BoardView = {
    waiting: [card({ address: 't1', status: 'blocked', question: 'Proceed?' })],
    done: [
      card({
        address: 't2',
        status: 'done',
        progress: { text: 'All done.', since: 5, sinceIsLowerBound: true },
        lastReply: { summary: 'Answered "Yes"', at: 9, epoch: 2 },
      }),
    ],
    working: [card({ address: 't3', where: null, name: null, agent: null, title: 'Fix it' })],
    idle: [],
  }

  it('accepts a well-formed board', () => {
    expect(parseBoardView(board)).toEqual(board)
  })

  it('rejects a board missing a group', () => {
    expect(
      parseBoardView({ waiting: board.waiting, done: board.done, working: board.working })
    ).toBeNull()
  })

  it.each([
    { since: '5' },
    { status: 'sleeping' },
    { address: 3 },
    { repo: null },
    { progress: { text: 'x', since: 1 } },
    { lastReply: { summary: 'x', at: 1 } },
    { question: 4 },
  ])('rejects a card with a bad field %#', (bad) => {
    expect(parseBoardView({ ...board, idle: [{ ...card(), ...bad }] })).toBeNull()
  })

  it('accepts a card with an extra unknown field', () => {
    const extra = { ...board, idle: [{ ...card(), later: 'field' }] }
    expect(parseBoardView(extra)).toEqual(extra)
  })

  it.each([null, undefined, 'board', [], { waiting: 'x' }])('rejects %j', (value) => {
    expect(parseBoardView(value)).toBeNull()
  })
})

describe('parseConnection', () => {
  it.each(['connecting', 'connected', 'disconnected'] as const)('accepts %s', (herdr) => {
    expect(parseConnection({ herdr })).toBe(herdr)
  })

  it.each([{ herdr: 'online' }, {}, null, 'connected'])('rejects %j', (value) => {
    expect(parseConnection(value)).toBeNull()
  })
})

describe('parseOutput', () => {
  it('defaults a missing prompt to none', () => {
    expect(parseOutput({ text: 'x', truncated: false })).toEqual({
      text: 'x',
      truncated: false,
      prompt: { kind: 'none' },
    })
  })

  it('defaults a malformed prompt to none', () => {
    expect(parseOutput({ text: 'x', truncated: true, prompt: { kind: 'idle' } })?.prompt).toEqual({
      kind: 'none',
    })
  })

  it('keeps a well-formed prompt', () => {
    const prompt = { kind: 'idle', fingerprint: 'a'.repeat(64) }
    expect(parseOutput({ text: 'x', truncated: false, prompt })?.prompt).toEqual(prompt)
  })

  it.each([{ text: 1 }, { text: 'x' }, { text: 'x', truncated: 'no' }, null, 'x'])(
    'rejects %j',
    (value) => {
      expect(parseOutput(value)).toBeNull()
    }
  )
})

describe('parsePrompt', () => {
  const fingerprint = 'a'.repeat(64)
  const option = { n: 1, label: 'Yes', description: null, approving: true }
  const permission = {
    kind: 'permission',
    fingerprint,
    tool: 'Bash command',
    request: 'npm test',
    question: 'Proceed?',
    options: [option],
  }
  const choice = {
    kind: 'choice',
    fingerprint,
    header: null,
    question: 'Which?',
    options: [{ ...option, approving: false, description: 'd' }],
    freeTextOption: 2,
  }

  it.each([
    permission,
    choice,
    { ...choice, header: 'Branch', freeTextOption: null },
    { kind: 'idle', fingerprint },
    { kind: 'unrecognized', fingerprint },
    { kind: 'none' },
  ])('accepts a well-formed prompt %#', (value) => {
    expect(parsePrompt(value)).toEqual(value)
  })

  it.each([
    null,
    'permission',
    [],
    { kind: 'other', fingerprint },
    { kind: 'idle' },
    { kind: 'idle', fingerprint: 3 },
    { ...permission, options: undefined },
    { ...permission, options: 'Yes' },
    { ...permission, tool: undefined },
    { ...permission, request: 7 },
    { ...permission, question: null },
    { ...permission, options: [{ ...option, n: '1' }] },
    { ...permission, options: [{ ...option, label: null }] },
    { ...permission, options: [{ ...option, description: 4 }] },
    { ...permission, options: [{ ...option, approving: 'yes' }] },
    { ...permission, options: [null] },
    { ...choice, header: undefined },
    { ...choice, freeTextOption: '2' },
    { ...choice, question: undefined },
  ])('rejects a malformed prompt %#', (value) => {
    expect(parsePrompt(value)).toBeNull()
  })
})
