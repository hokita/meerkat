import { describe, expect, it } from 'vitest'
import {
  HcProtocolError,
  parseListResponse,
  parseReadResponse,
  parseReplyResponse,
  parseStreamLine,
  parseSubscribeResult,
} from './protocol.js'

function terminal(partial: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    address: 't7',
    argv: ['/bin/zsh', '-l'],
    cwd: '/Users/u/ghq/github.com/example/launch',
    state: 'live',
    created_ms: 1,
    screen: 'exact',
    cols: 80,
    rows: 24,
    name: null,
    labels: { where: 'app / 1', 'herdr.space': 'sp1' },
    status: { app: 'claude-code', state: 'idle' },
    status_ms: 1700,
    title: 'Fix the login bug',
    foreground: {
      pid: 1,
      name: 'claude',
      argv: ['claude'],
      cwd: '/Users/u/ghq/github.com/example/now',
    },
    turn: 3,
    ...partial,
  }
}

function listLine(terminals: unknown[]): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 'meerkat-1',
    result: { terminals, hidden_finished: 0, machines: [] },
  })
}

function errorLine(kind: string): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 'meerkat-1',
    error: { code: -32000, message: kind, data: { kind, hint: 'see hc ls' } },
  })
}

function eventLine(type: string, address: string, data: unknown): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    method: 'event',
    params: { type, terminal: address, seq: 9, data },
  })
}

describe('parseListResponse', () => {
  it('maps a reporting live terminal to an agent', () => {
    expect(parseListResponse(listLine([terminal()]))).toEqual([
      {
        address: 't7',
        name: null,
        status: 'idle',
        statusMs: 1700,
        app: 'claude-code',
        title: 'Fix the login bug',
        cwd: '/Users/u/ghq/github.com/example/now',
        where: 'app / 1',
        pid: 1,
        stage: null,
      },
    ])
  })

  it('reads the stage label and keeps only known stages', () => {
    const stageOf = (stage: unknown) =>
      parseListResponse(listLine([terminal({ labels: { where: 'app / 1', stage } })]))[0]?.stage
    expect(stageOf('review')).toBe('review')
    expect(stageOf('done')).toBe('done')
    expect(stageOf('shipping')).toBeNull()
    expect(stageOf('')).toBeNull()
  })

  it('keeps the name, falls back to the launch folder and treats an empty title as none', () => {
    const [agent] = parseListResponse(
      listLine([terminal({ name: 'review', foreground: null, title: '', labels: {} })])
    )
    expect(agent).toMatchObject({
      name: 'review',
      cwd: '/Users/u/ghq/github.com/example/launch',
      title: null,
      where: null,
      pid: null,
      stage: null,
    })
  })

  it.each([
    ['finished terminals', { state: 'finished' }],
    ['terminals without a status', { status: null }],
    ['terminals on other machines', { address: 'vps/t3' }],
    ['terminals without an address', { address: 7 }],
  ])('drops %s', (_label, partial) => {
    expect(parseListResponse(listLine([terminal(partial)]))).toEqual([])
  })

  it.each([
    ['error', 'error'],
    ['done', 'done'],
    ['blocked', 'blocked'],
    ['working', 'working'],
    ['thinking', 'unknown'],
  ])('maps the status word %s to %s', (word, status) => {
    const [agent] = parseListResponse(listLine([terminal({ status: { state: word } })]))
    expect(agent?.status).toBe(status)
    expect(agent?.app).toBeNull()
  })

  it('throws the error kind from an error envelope', () => {
    expect(() => parseListResponse(errorLine('unavailable'))).toThrow(
      expect.objectContaining({ kind: 'unavailable' })
    )
  })

  it.each(['not json', '[]', JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })])(
    'throws malformed for %s',
    (line) => {
      expect(() => parseListResponse(line)).toThrow(HcProtocolError)
      expect(() => parseListResponse(line)).toThrow(expect.objectContaining({ kind: 'malformed' }))
    }
  )
})

describe('parseSubscribeResult', () => {
  it('reads the snapshot that starts a subscription', () => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      id: 'meerkat-2',
      result: { seq: 206, channel: null, terminals: [terminal(), terminal({ address: 't9' })] },
    })
    expect(parseSubscribeResult(line).map((agent) => agent.address)).toEqual(['t7', 't9'])
  })

  it('throws on an error envelope', () => {
    expect(() => parseSubscribeResult(errorLine('not_found'))).toThrow(HcProtocolError)
  })
})

describe('parseStreamLine', () => {
  it('reads a status event', () => {
    const line = eventLine('status', 't9', {
      records: {},
      reported: true,
      status: { app: 'claude-code', msg: 'Running tests', state: 'working' },
      status_ms: 5000,
    })
    expect(parseStreamLine(line)).toEqual({
      kind: 'status',
      address: 't9',
      status: 'working',
      statusMs: 5000,
    })
  })

  it('treats a cleared status as a topology change', () => {
    expect(parseStreamLine(eventLine('status', 't9', { status: null, status_ms: null }))).toEqual({
      kind: 'topology',
    })
  })

  it('reads a title event', () => {
    expect(parseStreamLine(eventLine('title', 't9', { title: 'New title' }))).toEqual({
      kind: 'title',
      address: 't9',
      title: 'New title',
    })
  })

  it.each(['created', 'lost', 'restarted', 'finished', 'removed', 'labels'])(
    'treats %s as a topology change',
    (type) => {
      expect(parseStreamLine(eventLine(type, 't9', {}))).toEqual({ kind: 'topology' })
    }
  )

  it.each(['turn', 'size', 'keep', 'doc'])('treats %s as a sign of life only', (type) => {
    expect(parseStreamLine(eventLine(type, 't9', {}))).toEqual({ kind: 'alive' })
  })

  it('reads a heartbeat', () => {
    const line = JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: { seq: 206 } })
    expect(parseStreamLine(line)).toEqual({ kind: 'alive' })
  })

  it('reads a missed notification', () => {
    const line = JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq: 300 } })
    expect(parseStreamLine(line)).toEqual({ kind: 'missed' })
  })

  it('reads an error envelope as a stream error', () => {
    expect(parseStreamLine(errorLine('unavailable'))).toEqual({ kind: 'error' })
  })

  it.each([
    'garbage',
    '[]',
    JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'status' } }),
  ])('marks %s as malformed', (line) => {
    expect(parseStreamLine(line)).toEqual({ kind: 'malformed' })
  })
})

describe('parseReadResponse', () => {
  function readLine(result: unknown): string {
    return JSON.stringify({ jsonrpc: '2.0', id: 'meerkat-3', result })
  }

  it('reads a complete history read', () => {
    expect(parseReadResponse(readLine({ text: 'hi', complete: true, how: 'stitched' }))).toEqual({
      kind: 'ok',
      text: 'hi',
      complete: true,
      screenOnly: false,
    })
  })

  it('marks a screen-only read while the agent works', () => {
    const line = readLine({ text: 'hi', complete: false, how: 'screen', why: 'working' })
    expect(parseReadResponse(line)).toEqual({
      kind: 'ok',
      text: 'hi',
      complete: false,
      screenOnly: true,
    })
  })

  it.each(['not_found', 'finished'])('treats %s as gone', (kind) => {
    expect(parseReadResponse(errorLine(kind))).toEqual({ kind: 'gone' })
  })

  it('throws other errors with their kind', () => {
    expect(() => parseReadResponse(errorLine('machine_unknown'))).toThrow(
      expect.objectContaining({ kind: 'machine_unknown' })
    )
  })

  it('throws malformed without text', () => {
    expect(() => parseReadResponse(readLine({ complete: true }))).toThrow(
      expect.objectContaining({ kind: 'malformed' })
    )
  })
})

describe('parseReplyResponse', () => {
  it('accepts a result with a turn', () => {
    const line = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { turn: 4, status: 'idle' } })
    expect(() => parseReplyResponse(line)).not.toThrow()
  })

  it('throws the error kind', () => {
    expect(() => parseReplyResponse(errorLine('blocked'))).toThrow(
      expect.objectContaining({ kind: 'blocked' })
    )
  })

  it('throws malformed without a turn', () => {
    const line = JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })
    expect(() => parseReplyResponse(line)).toThrow(expect.objectContaining({ kind: 'malformed' }))
  })
})
