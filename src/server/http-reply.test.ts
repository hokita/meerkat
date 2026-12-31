import { afterEach, describe, expect, it } from 'vitest'
import {
  emptyBoard,
  get,
  harness,
  outputHarness,
  post,
  rawRequest,
  replyHeaders,
  runCleanups,
  screen,
  sends,
} from '../../test-support/http-harness.js'

afterEach(runCleanups)

describe('GET /api/sessions/:id/output', () => {
  it('reads the terminal through hc and returns sanitised text with a prompt', async () => {
    const h = await outputHarness('t11', 'idle')
    const reply = await get(h, '/api/sessions/t11/output')
    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toContain('application/json')
    expect(JSON.parse(reply.body)).toEqual({
      text: 'hello red world',
      truncated: false,
      prompt: { kind: 'unrecognized', fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) },
    })
    expect(h.fake.received).toEqual([
      {
        method: 'terminal.read',
        params: { terminal: 't11', lines: 120 },
      },
    ])
  })

  it('returns a recognized permission prompt with at most 40 lines', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const reply = await get(h, '/api/sessions/t2/output')
    const body = JSON.parse(reply.body) as {
      text: string
      prompt: { kind: string; fingerprint: string }
    }
    expect(body.prompt.kind).toBe('permission')
    expect(body.prompt.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(body.text.split('\n').length).toBeLessThanOrEqual(40)
  })

  it('returns no prompt for a working pane', async () => {
    const h = await outputHarness('t2', 'working')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const reply = await get(h, '/api/sessions/t2/output')
    expect((JSON.parse(reply.body) as { prompt: unknown }).prompt).toEqual({ kind: 'none' })
  })

  it('marks clipped output as truncated', async () => {
    const h = await outputHarness('t2', 'working')
    h.fake.setRead('t2', 'x'.repeat(70000))
    const reply = await get(h, '/api/sessions/t2/output')
    const body = JSON.parse(reply.body) as { text: string; truncated: boolean }
    expect(body.truncated).toBe(true)
    expect(body.text.length).toBe(65536)
  })

  it('answers 409 session_changed when the card moves on during the read', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const look = h.stub.card
    let looks = 0
    h.stub.card = (address) => {
      looks += 1
      const found = look(address)
      return looks > 1 && found !== undefined
        ? { ...found, statusEpoch: found.statusEpoch + 1 }
        : found
    }
    const reply = await get(h, '/api/sessions/t2/output')
    expect(reply.status).toBe(409)
    expect(JSON.parse(reply.body)).toEqual({ error: 'session_changed' })
  })

  it('accepts a percent-encoded address', async () => {
    const h = await outputHarness('t11')
    const reply = await get(h, '/api/sessions/%74%31%31/output')
    expect(reply.status).toBe(200)
  })

  it('answers 404 session_closed for an unknown pane', async () => {
    const h = await harness()
    const reply = await get(h, '/api/sessions/t77/output')
    expect(reply.status).toBe(404)
    expect(JSON.parse(reply.body)).toEqual({ error: 'session_closed' })
  })

  it('answers 503 without calling Herdr when disconnected', async () => {
    const h = await harness({ state: { herdr: 'disconnected', board: emptyBoard, workers: [] } })
    const reply = await get(h, '/api/sessions/t11/output')
    expect(reply.status).toBe(503)
    expect(h.fake.received).toEqual([])
  })

  it('answers 503 without calling Herdr while still connecting', async () => {
    const h = await harness({ state: { herdr: 'connecting', board: emptyBoard, workers: [] } })
    const reply = await get(h, '/api/sessions/t11/output')
    expect(reply.status).toBe(503)
    expect(h.fake.received).toEqual([])
  })

  it('answers 400 without calling Herdr for invalid addresses', async () => {
    const h = await harness()
    for (const path of [
      '/api/sessions/..%2Fetc/output',
      '/api/sessions/w1:p1/output',
      '/api/sessions/t1;x/output',
      '/api/sessions/vps%2Ft1/output',
      '/api/sessions/%E0%A4%A/output',
      '/api/sessions/w1/output',
    ]) {
      expect((await get(h, path)).status).toBe(400)
    }
    expect(h.fake.received).toEqual([])
  })

  it('answers 502 herdr_error when Herdr is unreachable', async () => {
    const h = await outputHarness('t11')
    await h.fake.stop()
    const reply = await get(h, '/api/sessions/t11/output')
    expect(reply.status).toBe(502)
    expect(JSON.parse(reply.body)).toEqual({ error: 'herdr_error' })
  })
})

describe('POST /api/sessions/:id/reply', () => {
  it('re-reads the terminal and sends the chosen option', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const output = JSON.parse((await get(h, '/api/sessions/t2/output')).body) as {
      prompt: { fingerprint: string }
    }
    h.fake.received.length = 0
    const reply = await post(h, 't2', {
      replyId: 'reply-0001',
      fingerprint: output.prompt.fingerprint,
      action: { type: 'option', n: 1 },
    })
    expect(reply.status).toBe(200)
    expect(JSON.parse(reply.body)).toEqual({ sent: 1 })
    expect(h.fake.received.map((r) => r.method)).toEqual(['terminal.read', 'terminal.keys'])
    expect(h.fake.received[1]?.params).toEqual({ terminal: 't2', keys: ['1'] })
    expect(h.stub.replies).toEqual([['t2', 'Answered "Yes"']])
    expect(h.stub.refreshed).toEqual(['t2'])
    const again = await post(h, 't2', {
      replyId: 'reply-0001',
      fingerprint: output.prompt.fingerprint,
      action: { type: 'option', n: 1 },
    })
    expect(JSON.parse(again.body)).toEqual({ sent: 1 })
    expect(sends(h)).toEqual(['terminal.keys'])
  })

  it('refuses the first fingerprint after a send even when the screen is the same', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const output = JSON.parse((await get(h, '/api/sessions/t2/output')).body) as {
      prompt: { fingerprint: string }
    }
    const first = await post(h, 't2', {
      replyId: 'reply-0001',
      fingerprint: output.prompt.fingerprint,
      action: { type: 'option', n: 1 },
    })
    expect(first.status).toBe(200)
    const second = await post(h, 't2', {
      replyId: 'reply-0002',
      fingerprint: output.prompt.fingerprint,
      action: { type: 'option', n: 1 },
    })
    expect(second.status).toBe(409)
    expect((JSON.parse(second.body) as { error: string }).error).toBe('prompt_changed')
    expect(sends(h)).toEqual(['terminal.keys'])
  })

  it('answers 409 prompt_changed with the fresh prompt and sends nothing', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const reply = await post(h, 't2', {
      replyId: 'reply-0001',
      fingerprint: 'f'.repeat(64),
      action: { type: 'option', n: 1 },
    })
    expect(reply.status).toBe(409)
    const body = JSON.parse(reply.body) as { error: string; prompt: { kind: string } }
    expect(body.error).toBe('prompt_changed')
    expect(body.prompt.kind).toBe('permission')
    expect(sends(h)).toEqual([])
  })

  it('refuses a missing token with 403 and a form content type with 415', async () => {
    const h = await outputHarness('t2')
    const action = {
      replyId: 'reply-0001',
      fingerprint: 'f'.repeat(64),
      action: { type: 'option', n: 1 },
    }
    const noToken = { ...replyHeaders(h) }
    delete noToken['X-Meerkat-Token']
    expect((await post(h, 't2', action, noToken)).status).toBe(403)
    const form = { ...replyHeaders(h), 'Content-Type': 'application/x-www-form-urlencoded' }
    expect((await post(h, 't2', action, form)).status).toBe(415)
    expect(h.fake.received).toEqual([])
  })

  it('refuses repeated Origin or X-Meerkat-Token headers with 403', async () => {
    const h = await outputHarness('t2')
    h.fake.setRead('t2', screen('permission-bash.txt'))
    const body = JSON.stringify({
      replyId: 'reply-0001',
      fingerprint: 'f'.repeat(64),
      action: { type: 'option', n: 1 },
    })
    const origin = `Origin: http://localhost:${h.port}`
    const token = `X-Meerkat-Token: ${h.token}`
    const send = (headers: string[]) =>
      rawRequest(
        h,
        [
          'POST /api/sessions/t2/reply HTTP/1.1',
          `Host: localhost:${h.port}`,
          ...headers,
          'Content-Type: application/json',
          `Content-Length: ${Buffer.byteLength(body)}`,
          'Connection: close',
          '',
          body,
        ].join('\r\n')
      )
    for (const headers of [
      [origin, origin, token],
      [origin, token, token],
    ]) {
      expect((await send(headers)).startsWith('HTTP/1.1 403')).toBe(true)
    }
    expect(h.fake.received).toEqual([])
    expect((await send([origin, token])).startsWith('HTTP/1.1 409')).toBe(true)
    expect(sends(h)).toEqual([])
  })

  it('answers 413 for a body over 8 KB', async () => {
    const h = await outputHarness('t2')
    const reply = await post(h, 't2', ' '.repeat(9000))
    expect(reply.status).toBe(413)
    expect(JSON.parse(reply.body)).toEqual({ error: 'body_too_large' })
    expect(h.fake.received).toEqual([])
  })

  it('answers 405 Allow: POST for other methods on the reply route', async () => {
    const h = await outputHarness('t2')
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const reply = await get(h, '/api/sessions/t2/reply', { method, headers: replyHeaders(h) })
      expect(reply.status).toBe(405)
      expect(reply.headers['allow']).toBe('POST')
    }
    expect(h.fake.received).toEqual([])
  })
})
