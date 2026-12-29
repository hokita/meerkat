import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { isAllowedHost, listen, PortInUseError } from './http.js'
import {
  addCleanup,
  get,
  harness,
  openStream,
  runCleanups,
} from '../../test-support/http-harness.js'

afterEach(runCleanups)

describe('isAllowedHost', () => {
  it('accepts only localhost and 127.0.0.1 with the port', () => {
    expect(isAllowedHost('localhost:4321', 4321)).toBe(true)
    expect(isAllowedHost('127.0.0.1:4321', 4321)).toBe(true)
    for (const host of [
      'localhost',
      'localhost:4322',
      'evil.example:4321',
      '127.0.0.1.evil.example:4321',
      '[::1]:4321',
      'LOCALHOST:4321',
      undefined,
    ]) {
      expect(isAllowedHost(host, 4321)).toBe(false)
    }
  })
})

describe('host check and method guard', () => {
  it('answers 421 for a foreign Host and 200 for localhost', async () => {
    const h = await harness()
    const foreign = await get(h, '/', { host: 'evil.example:4321' })
    expect(foreign.status).toBe(421)
    expect(foreign.body).not.toContain('<title>')
    const ok = await get(h, '/')
    expect(ok.status).toBe(200)
    expect(ok.headers['content-type']).toContain('text/html')
  })

  it('answers 421 with nosniff when the Host header is missing', async () => {
    const h = await harness()
    for (const request of [
      'GET / HTTP/1.0\r\n\r\n',
      'GET / HTTP/1.1\r\nConnection: close\r\n\r\n',
    ]) {
      const raw = await new Promise<string>((resolve, reject) => {
        const socket = net.connect(h.port, '127.0.0.1', () => socket.write(request))
        let data = ''
        socket.setEncoding('utf8')
        socket.on('data', (chunk: string) => (data += chunk))
        socket.on('end', () => resolve(data))
        socket.on('error', reject)
      })
      expect(raw.startsWith('HTTP/1.1 421')).toBe(true)
      expect(raw.toLowerCase()).toContain('x-content-type-options: nosniff')
      expect(raw.toLowerCase()).toContain('cache-control: no-store')
    }
  })

  it('checks the Host before the output route reaches Herdr', async () => {
    const h = await harness()
    const reply = await get(h, '/api/sessions/t11/output', { host: 'evil.example:4321' })
    expect(reply.status).toBe(421)
    expect(h.fake.received).toEqual([])
  })

  it('never sends CORS headers and always sends nosniff', async () => {
    const h = await harness()
    const headers = { Origin: 'https://evil.example' }
    const replies = [
      await get(h, '/', { headers }),
      await get(h, '/api/sessions/t11/output', { headers }),
      await get(h, '/api/nothing', { headers }),
      await get(h, '/', { host: 'evil.example:4321', headers }),
      await get(h, '/api/events', { method: 'OPTIONS', headers }),
    ]
    const stream = await openStream(h)
    for (const reply of replies) {
      expect(Object.keys(reply.headers).filter((k) => k.startsWith('access-control-'))).toEqual([])
      expect(reply.headers['x-content-type-options']).toBe('nosniff')
      expect(reply.headers['cache-control']).toBe('no-store')
    }
    expect(Object.keys(stream.res.headers).filter((k) => k.startsWith('access-control-'))).toEqual(
      []
    )
  })

  it('answers 405 with Allow: GET for other methods', async () => {
    const h = await harness()
    const options = await get(h, '/api/events', { method: 'OPTIONS' })
    expect(options.status).toBe(405)
    expect(options.headers['allow']).toBe('GET')
    const post = await get(h, '/api/sessions/t1/output', { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers['allow']).toBe('GET')
    expect(h.fake.received).toEqual([])
  })
})

describe('guard headers and token', () => {
  it('writes the token into index.html on / and on the SPA fallback', async () => {
    const h = await harness()
    for (const route of ['/', '/some/route']) {
      const reply = await get(h, route)
      expect(reply.body).toContain(`<meta name="meerkat-token" content="${h.token}"`)
    }
  })

  it('sends frame-blocking headers on every HTML response', async () => {
    const h = await harness()
    for (const route of ['/', '/some/route']) {
      const reply = await get(h, route)
      expect(reply.headers['x-frame-options']).toBe('DENY')
      expect(reply.headers['content-security-policy']).toBe("frame-ancestors 'none'")
      expect(reply.headers['x-content-type-options']).toBe('nosniff')
      expect(reply.headers['cache-control']).toBe('no-store')
    }
  })

  it('does not put the token in non-HTML responses', async () => {
    const h = await harness()
    const reply = await get(h, '/assets/a.js')
    expect(reply.body).not.toContain(h.token)
    expect(reply.headers['x-frame-options']).toBeUndefined()
  })

  it('answers OPTIONS on the reply route with 405, Allow: POST and no CORS headers', async () => {
    const h = await harness()
    const reply = await get(h, '/api/sessions/t11/reply', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-meerkat-token,content-type',
      },
    })
    expect(reply.status).toBe(405)
    expect(reply.headers['allow']).toBe('POST')
    expect(Object.keys(reply.headers).filter((k) => k.startsWith('access-control-'))).toEqual([])
    expect(h.fake.received).toEqual([])
  })

  it('never logs the token', async () => {
    const calls: unknown[][] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => {
      const original = console[name]
      console[name] = (...args: unknown[]) => void calls.push(args)
      return () => {
        console[name] = original
      }
    })
    try {
      const h = await harness()
      await get(h, '/')
      expect(JSON.stringify(calls)).not.toContain(h.token)
    } finally {
      for (const restore of spies) restore()
    }
  })
})

describe('listen', () => {
  it('rejects with PortInUseError when the port is taken', async () => {
    const holder = http.createServer()
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', () => resolve()))
    addCleanup(() => new Promise<void>((resolve) => holder.close(() => resolve())))
    const port = (holder.address() as AddressInfo).port
    const other = http.createServer()
    await expect(listen(other, port)).rejects.toThrow(PortInUseError)
    await expect(listen(other, port)).rejects.toThrow(
      `Port ${port} is already in use. Meerkat needs exactly this port; free it and run npm start again.`
    )
  })

  it('binds to 127.0.0.1', async () => {
    const server = http.createServer()
    await listen(server, 0)
    addCleanup(() => new Promise<void>((resolve) => server.close(() => resolve())))
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
  })
})
