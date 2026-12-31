import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeTerminal, startFakeHc, type FakeHc } from '../../test-support/fake-hc.js'
import { READ_METHODS } from './hc/allowlist.js'
import { createHcClient, type HcClient } from './hc/client.js'
import { createSupervisor, type Supervisor, type SupervisorState } from './supervisor.js'

const TIMINGS = { debounceMs: 5, backoffInitialMs: 10, backoffMaxMs: 40, reconcileMs: 200 }
const HOME = '/Users/u'
const PROGRESS = { progressIntervalMs: 50 }

const supervisors: Supervisor[] = []
const fakes: FakeHc[] = []
const allReceived: string[] = []

afterEach(async () => {
  for (const supervisor of supervisors.splice(0)) await supervisor.stop()
  for (const fake of fakes.splice(0)) {
    await fake.stop()
    allReceived.push(...fake.received.map((request) => request.method))
  }
})

function screen(name: string): string {
  return readFileSync(new URL(`../../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function idle(address: string, state = 'idle') {
  return fakeTerminal({ address, status: { app: 'claude-code', state } })
}

async function startFake(terminals: unknown[] = [idle('t1'), idle('t2')]) {
  const fake = await startFakeHc({ terminals })
  fakes.push(fake)
  return fake
}

function supervise(
  client: HcClient,
  overrides: Partial<Parameters<typeof createSupervisor>[0]> = {}
) {
  const supervisor = createSupervisor({
    client,
    home: HOME,
    log: () => undefined,
    ...TIMINGS,
    ...overrides,
  })
  supervisors.push(supervisor)
  return supervisor
}

function clientFor(fake: FakeHc): HcClient {
  return createHcClient({ socketPath: fake.socketPath })
}

function count(fake: FakeHc, method: string): number {
  return fake.received.filter((request) => request.method === method).length
}

function addresses(state: SupervisorState): string[] {
  return [...state.board.waiting, ...state.board.done, ...state.board.working, ...state.board.idle]
    .map((card) => card.address)
    .sort()
}

function cardOf(supervisor: Supervisor, address: string) {
  const board = supervisor.current().board
  return [...board.waiting, ...board.done, ...board.working, ...board.idle].find(
    (card) => card.address === address
  )
}

function done(supervisor: Supervisor): string[] {
  return supervisor.current().board.done.map((card) => card.address)
}

describe('supervisor', () => {
  it('starts connecting with an empty board', () => {
    const supervisor = supervise(createHcClient({ socketPath: '/nonexistent/c.sock' }))
    expect(supervisor.current()).toEqual({
      herdr: 'connecting',
      board: { waiting: [], done: [], working: [], idle: [] },
      workers: [],
    })
  })

  it('goes from connecting to disconnected when hc is not there', async () => {
    const supervisor = supervise(createHcClient({ socketPath: '/nonexistent/c.sock' }))
    const connections: string[] = []
    supervisor.onChange((state) => connections.push(state.herdr))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    expect(connections).toEqual(['disconnected'])
  })

  it('builds the board from the subscription snapshot with one request', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { reconcileMs: 60_000 })
    const connections: string[] = []
    supervisor.onChange((state) => connections.push(state.herdr))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(connections[0]).toBe('connected')
    expect(addresses(supervisor.current())).toEqual(['t1', 't2'])
    expect(fake.received.filter((r) => r.method !== 'terminal.read')).toEqual([
      { method: 'events.subscribe', params: {} },
    ])
  })

  it('keeps each session folder, process and stage label, and tells listeners when a label changes', async () => {
    const terminal = fakeTerminal({
      address: 't1',
      cwd: '/Users/u/ghq/github.com/hokita/lynx-fix',
      foreground: {
        pid: 4321,
        name: 'claude',
        argv: ['claude'],
        cwd: '/Users/u/ghq/github.com/hokita/lynx-fix',
      },
    })
    const fake = await startFake([terminal])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(supervisor.current().workers).toEqual([
      { address: 't1', cwd: '/Users/u/ghq/github.com/hokita/lynx-fix', pid: 4321, stage: null },
    ])
    const seen: SupervisorState[] = []
    supervisor.onChange((state) => seen.push(state))

    fake.setTerminals([{ ...terminal, labels: { ...terminal.labels, stage: 'review' } }])
    fake.pushEvent('labels', 't1')

    await vi.waitFor(() => expect(seen.at(-1)?.workers[0]?.stage).toBe('review'))
  })

  it('leaves out plain programs and finished terminals', async () => {
    const fake = await startFake([
      idle('t1'),
      fakeTerminal({ address: 't2', status: null }),
      fakeTerminal({ address: 't3', state: 'finished' }),
    ])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(addresses(supervisor.current())).toEqual(['t1'])
  })

  it('moves a card on a status event and uses the core status time', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    const seen: SupervisorState[] = []
    supervisor.onChange((state) => seen.push(state))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.pushStatus('t1', 'done', 4242)
    await vi.waitFor(() => expect(done(supervisor)).toEqual(['t1']))
    expect(cardOf(supervisor, 't1')).toMatchObject({ since: 4242, sinceIsLowerBound: false })
    expect(seen.at(-1)?.board.done).toHaveLength(1)
  })

  it('puts an error status in Waiting for you', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.pushStatus('t2', 'error')
    await vi.waitFor(() =>
      expect(supervisor.current().board.waiting.map((card) => card.address)).toEqual(['t2'])
    )
  })

  it('updates the title on a title event', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.pushEvent('title', 't1', { title: 'Fix the login bug' })
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.title).toBe('Fix the login bug'))
  })

  it('applies events that arrive in the same chunk as the subscription snapshot', async () => {
    const fake = await startFake()
    const event = (type: string, address: string, data: object) =>
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'event',
        params: { type, terminal: address, seq: 500, data },
      })
    fake.setSubscribeTrailer([
      event('status', 't1', { status: { app: 'claude-code', state: 'blocked' }, status_ms: 7000 }),
      event('title', 't2', { title: 'Fix the login bug' }),
    ])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')).toMatchObject({ status: 'blocked', since: 7000 })
    )
    expect(cardOf(supervisor, 't2')?.title).toBe('Fix the login bug')
    expect(count(fake, 'terminal.list')).toBe(0)
  })

  it('ignores junk and heartbeats, and survives a throwing listener', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    const seen: SupervisorState[] = []
    supervisor.onChange(() => {
      throw new Error('listener failure')
    })
    supervisor.onChange((state) => seen.push(state))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    const before = seen.length
    fake.pushStatus('t1', 'idle')
    fake.pushRaw('not json')
    fake.heartbeat()
    fake.pushEvent('turn', 't1', { turn: 4 })
    fake.pushStatus('t1', 'done')
    await vi.waitFor(() => expect(seen.length).toBe(before + 1))
    expect(supervisor.current().herdr).toBe('connected')
  })

  it('stops notifying a listener once unsubscribed', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    const listener = vi.fn()
    const unsubscribe = supervisor.onChange(listener)
    unsubscribe()
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(listener).not.toHaveBeenCalled()
  })

  it('lists terminals when a status arrives for an unknown terminal', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setTerminals([idle('t1'), idle('t2'), idle('t3', 'working')])
    fake.pushStatus('t3', 'working')
    await vi.waitFor(() => expect(addresses(supervisor.current())).toEqual(['t1', 't2', 't3']))
    expect(count(fake, 'events.subscribe')).toBe(1)
  })

  it.each(['created', 'finished', 'removed', 'lost', 'labels'])(
    'lists terminals after a %s event',
    async (type) => {
      const fake = await startFake()
      const supervisor = supervise(clientFor(fake))
      supervisor.start()
      await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
      fake.setTerminals([idle('t1'), idle('t4')])
      fake.pushEvent(type, 't4')
      await vi.waitFor(() => expect(addresses(supervisor.current())).toEqual(['t1', 't4']))
      expect(count(fake, 'events.subscribe')).toBe(1)
    }
  )

  it('drops a card whose agent cleared its status', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setTerminals([idle('t1'), fakeTerminal({ address: 't2', status: null })])
    fake.pushStatus('t2', null)
    await vi.waitFor(() => expect(addresses(supervisor.current())).toEqual(['t1']))
  })

  it('lists terminals again after a missed notification', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setTerminals([idle('t1', 'done')])
    fake.pushRaw(JSON.stringify({ jsonrpc: '2.0', method: 'missed', params: { seq: 500 } }))
    await vi.waitFor(() => expect(done(supervisor)).toEqual(['t1']))
    expect(addresses(supervisor.current())).toEqual(['t1'])
  })

  it('collapses a burst of topology events into one list', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { debounceMs: 30, reconcileMs: 60_000 })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    for (let i = 0; i < 3; i += 1) fake.pushEvent('created', `t${10 + i}`)
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(count(fake, 'terminal.list')).toBe(1)
  })

  it('does not lose a topology event that arrives while a list is in flight', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { reconcileMs: 60_000 })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setListDelay(100)
    fake.pushEvent('created', 't5')
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBe(1))
    fake.pushEvent('created', 't6')
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBe(2))
  })

  it('does not let an older in-flight list undo a status event received meanwhile', async () => {
    const fake = await startFake()
    let clock = 1000
    const supervisor = supervise(clientFor(fake), { reconcileMs: 60_000, now: () => clock })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setListDelay(100)
    fake.pushEvent('created', 't9')
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBe(1))
    clock = 2000
    fake.pushStatus('t1', 'done')
    await vi.waitFor(() => expect(done(supervisor)).toEqual(['t1']))
    const seen: SupervisorState[] = []
    supervisor.onChange((state) => seen.push(state))
    fake.setListDelay(0)
    fake.setTerminals([idle('t1', 'done'), idle('t2')])
    clock = 3000
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBe(2))
    await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0))
    expect(seen.every((state) => state.board.done.some((c) => c.address === 't1'))).toBe(true)
    expect(supervisor.current().board.done).toEqual([
      expect.objectContaining({ address: 't1', since: 2000, sinceIsLowerBound: false }),
    ])
  })

  it('recovers after hc restarts mid-stream', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    await fake.stop()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    expect(addresses(supervisor.current())).toEqual(['t1', 't2'])
    fake.setTerminals([idle('t7')])
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(addresses(supervisor.current())).toEqual(['t7'])
    expect(count(fake, 'events.subscribe')).toBeGreaterThanOrEqual(2)
  })

  it('connects once hc starts after Meerkat', async () => {
    const fake = await startFake()
    await fake.stop()
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(addresses(supervisor.current())).toEqual(['t1', 't2'])
  })

  it('treats a silent stream as dead and subscribes again', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { silenceMs: 60, reconcileMs: 60_000 })
    const connections: string[] = []
    supervisor.onChange((state) => connections.push(state.herdr))
    supervisor.start()
    await vi.waitFor(() => expect(count(fake, 'events.subscribe')).toBeGreaterThanOrEqual(2))
    expect(connections).toContain('disconnected')
  })

  it('stays connected while heartbeats keep arriving', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { silenceMs: 100, reconcileMs: 60_000 })
    const beat = setInterval(() => fake.heartbeat(), 20)
    supervisor.start()
    await new Promise((resolve) => setTimeout(resolve, 400))
    clearInterval(beat)
    expect(count(fake, 'events.subscribe')).toBe(1)
    expect(supervisor.current().herdr).toBe('connected')
  })

  it('treats every status time without a core time as a lower bound after an outage', async () => {
    const fake = await startFake()
    let clock = 1000
    const supervisor = supervise(clientFor(fake), { now: () => clock })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    clock = 2000
    fake.pushStatus('t1', 'done')
    await vi.waitFor(() =>
      expect(supervisor.current().board.done).toEqual([
        expect.objectContaining({ address: 't1', since: 2000, sinceIsLowerBound: false }),
      ])
    )
    await fake.stop()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    fake.setTerminals([idle('t1', 'done'), idle('t2')])
    clock = 5000
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    const { waiting, done: finished, working, idle: resting } = supervisor.current().board
    expect(waiting).toEqual([])
    expect(finished.map((card) => card.address)).toEqual(['t1'])
    for (const card of [...finished, ...working, ...resting]) {
      expect(card).toMatchObject({ since: 5000, sinceIsLowerBound: true })
    }
  })

  it('backs off up to the cap while hc is absent, then connects', async () => {
    const fake = await startFake()
    await fake.stop()
    const real = clientFor(fake)
    const attempts: number[] = []
    const client: HcClient = {
      request: (method, params) => real.request(method, params),
      subscribe(onLine) {
        attempts.push(performance.now())
        return real.subscribe(onLine)
      },
    }
    const supervisor = supervise(client)
    supervisor.start()
    await vi.waitFor(() => expect(attempts.length).toBeGreaterThanOrEqual(6))
    expect(supervisor.current().herdr).toBe('disconnected')
    const gaps = attempts.slice(1).map((time, i) => time - (attempts[i] ?? 0))
    expect(gaps[0]).toBeLessThan(gaps[3] ?? 0)
    for (const gap of gaps) expect(gap).toBeLessThan(40 + 100)
    expect(gaps.at(-1)).toBeGreaterThanOrEqual(35)
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
  })

  it('logs why Herdr is not reachable once per disconnect', async () => {
    const fake = await startFake()
    await fake.stop()
    const real = clientFor(fake)
    let attempts = 0
    const client: HcClient = {
      request: (method, params) => real.request(method, params),
      subscribe(onLine) {
        attempts += 1
        return real.subscribe(onLine)
      },
    }
    const logged: string[] = []
    const supervisor = supervise(client, { log: (message) => logged.push(message) })
    supervisor.start()
    await vi.waitFor(() => expect(attempts).toBeGreaterThanOrEqual(3))
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatch(/^Herdr not reachable: .+/)
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    await fake.stop()
    await vi.waitFor(() => expect(logged).toHaveLength(2))
  })

  it('backs off while hc keeps rejecting the subscription', async () => {
    const fake = await startFake()
    fake.setSubscribeError({ kind: 'unavailable', message: 'no' })
    const real = clientFor(fake)
    const attempts: number[] = []
    const client: HcClient = {
      request: (method, params) => real.request(method, params),
      subscribe(onLine) {
        attempts.push(performance.now())
        return real.subscribe(onLine)
      },
    }
    const supervisor = supervise(client)
    supervisor.start()
    await vi.waitFor(() => expect(attempts.length).toBeGreaterThanOrEqual(6))
    const gaps = attempts.slice(1).map((time, i) => time - (attempts[i] ?? 0))
    expect(gaps[0]).toBeLessThan(gaps[3] ?? 0)
    expect(gaps.at(-1)).toBeGreaterThanOrEqual(35)
    fake.setSubscribeError(null)
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
  })

  it('treats an error on the stream as a disconnect and recovers', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake))
    const connections: string[] = []
    supervisor.onChange((state) => connections.push(state.herdr))
    supervisor.start()
    await vi.waitFor(() => expect(count(fake, 'events.subscribe')).toBe(1))
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.pushRaw(
      JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'boom', data: { kind: 'internal' } },
      })
    )
    await vi.waitFor(() => expect(count(fake, 'events.subscribe')).toBe(2))
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(connections).toEqual(['connected', 'disconnected', 'connected'])
  })

  it('lists terminals every reconcile interval without subscribing again', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { reconcileMs: 50 })
    supervisor.start()
    await vi.waitFor(() => expect(count(fake, 'terminal.list')).toBeGreaterThanOrEqual(2))
    expect(count(fake, 'events.subscribe')).toBe(1)
    expect(supervisor.current().herdr).toBe('connected')
  })

  it('picks up changes found by reconcile', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), { reconcileMs: 50 })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    fake.setTerminals([idle('t8')])
    await vi.waitFor(() => expect(addresses(supervisor.current())).toEqual(['t8']))
  })

  it('records a reply on the card, publishes it and expires it on the reconcile tick', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    let clock = 1000
    const supervisor = supervise(clientFor(fake), { reconcileMs: 50, now: () => clock })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.card('t1')).toBeDefined())
    expect(supervisor.card('nope')).toBeUndefined()
    const published: unknown[] = []
    supervisor.onChange((state) => published.push(state))
    supervisor.recordReply('t1', 'Yes')
    expect(supervisor.card('t1')?.lastReply).toEqual({ summary: 'Yes', at: 1000, epoch: 0 })
    expect(cardOf(supervisor, 't1')?.lastReply?.summary).toBe('Yes')
    expect(published).toHaveLength(1)
    clock = 1000 + 600_000
    await vi.waitFor(() => expect(supervisor.card('t1')?.lastReply).toBeNull())
  })

  it('markSent bumps the card epoch, keeps the reply and publishes', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.card('t1')).toBeDefined())
    supervisor.recordReply('t1', 'Yes')
    const before = supervisor.card('t1')?.statusEpoch ?? -1
    const published: unknown[] = []
    supervisor.onChange((state) => published.push(state))
    supervisor.markSent('t1')
    expect(supervisor.card('t1')?.statusEpoch).toBeGreaterThan(before)
    expect(supervisor.card('t1')?.lastReply?.summary).toBe('Yes')
    expect(published).toHaveLength(1)
    supervisor.markSent('nope')
    expect(published).toHaveLength(1)
  })

  it('does not publish a reply for an unknown terminal', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.card('t1')).toBeDefined())
    const published: unknown[] = []
    supervisor.onChange((state) => published.push(state))
    supervisor.recordReply('nope', 'Yes')
    expect(published).toHaveLength(0)
  })

  it('keeps status epochs increasing across an observation gap', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    const supervisor = supervise(clientFor(fake))
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.card('t1')).toBeDefined())
    const before = supervisor.card('t1')?.statusEpoch ?? -1
    await fake.stop()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    await fake.restart()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('connected'))
    expect(supervisor.card('t1')?.statusEpoch).toBeGreaterThan(before)
  })

  it('stop closes the subscription and makes no further requests', async () => {
    const fake = await startFake([idle('t1', 'working')])
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), { reconcileMs: 20, ...PROGRESS })
    supervisor.start()
    await vi.waitFor(() => expect(count(fake, 'events.subscribe')).toBe(1))
    await vi.waitFor(() => expect(count(fake, 'terminal.read')).toBeGreaterThan(1))
    await supervisor.stop()
    const total = fake.received.length
    const connections = fake.connectionCount
    fake.pushStatus('t1', 'done')
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(fake.received.length).toBe(total)
    expect(fake.connectionCount).toBe(connections)
  })

  it('cards get progress after they appear', async () => {
    const fake = await startFake()
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.progress).toMatchObject({
        text: 'Halfway there.',
        sinceIsLowerBound: true,
      })
    )
  })

  it("a working card's progress updates on the interval", async () => {
    const fake = await startFake([idle('t1', 'working')])
    fake.setRead('t1', '⏺ Halfway there.', 'working')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Halfway there.'))
    fake.setRead('t1', '⏺ Almost done.', 'working')
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.progress).toMatchObject({
        text: 'Almost done.',
        sinceIsLowerBound: false,
      })
    )
  })

  it('a blocked card shows its newest sentence from a screen-only read', async () => {
    const fake = await startFake()
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Halfway there.'))
    fake.setRead(
      't1',
      '⏺ Need your OK to proceed.\n─────\n Do you want to proceed?\n ❯ 1. Yes',
      'blocked'
    )
    fake.pushStatus('t1', 'blocked')
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Need your OK to proceed.')
    )
  })

  it('a blocked card gets the question of its prompt and loses it when it works again', async () => {
    const fake = await startFake()
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')).toBeDefined())
    fake.setRead('t1', screen('permission-bash.txt'), 'blocked')
    fake.pushStatus('t1', 'blocked')
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.question).toBe('Bash command: Do you want to proceed?')
    )
    fake.setRead('t1', '⏺ Running it now.', 'working')
    fake.pushStatus('t1', 'working')
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.status).toBe('working'))
    expect(cardOf(supervisor, 't1')?.question).toBeNull()
  })

  it('a blocked card picks up a new question while it stays blocked', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    fake.setRead('t1', screen('permission-bash.txt'), 'blocked')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.question).toBe('Bash command: Do you want to proceed?')
    )
    fake.setRead('t1', screen('permission-edit.txt'), 'blocked')
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.question).toBe(
        'Create file: Do you want to create notes.txt?'
      )
    )
    expect(cardOf(supervisor, 't1')?.status).toBe('blocked')
  })

  it('a failed read keeps the previous sentence and its age', async () => {
    const fake = await startFake()
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Halfway there.'))
    const before = cardOf(supervisor, 't1')?.progress
    fake.setRead('t1', null)
    const reads = count(fake, 'terminal.read')
    fake.pushStatus('t1', 'blocked')
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.status).toBe('blocked'))
    await vi.waitFor(() => expect(count(fake, 'terminal.read')).toBeGreaterThan(reads))
    await new Promise((resolve) => setTimeout(resolve, 2 * PROGRESS.progressIntervalMs))
    expect(cardOf(supervisor, 't1')?.progress).toEqual(before)
  })

  it('refreshProgress re-reads a card at once', async () => {
    const fake = await startFake([idle('t1', 'blocked')])
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), { progressIntervalMs: 60_000 })
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Halfway there.'))
    fake.setRead('t1', '⏺ Answered from Meerkat.')
    supervisor.refreshProgress('t1')
    await vi.waitFor(() =>
      expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Answered from Meerkat.')
    )
  })

  it('a status change triggers a read of an idle card', async () => {
    const fake = await startFake()
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('Halfway there.'))
    fake.setRead('t1', '⏺ All finished.')
    fake.pushStatus('t1', 'done')
    await vi.waitFor(() => expect(cardOf(supervisor, 't1')?.progress?.text).toBe('All finished.'))
  })

  it('makes no progress reads while hc is down and resumes after', async () => {
    const fake = await startFake([idle('t1', 'working')])
    fake.setRead('t1', '⏺ Halfway there.')
    const supervisor = supervise(clientFor(fake), PROGRESS)
    supervisor.start()
    await vi.waitFor(() => expect(count(fake, 'terminal.read')).toBeGreaterThan(1))
    await fake.stop()
    await vi.waitFor(() => expect(supervisor.current().herdr).toBe('disconnected'))
    const reads = count(fake, 'terminal.read')
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(count(fake, 'terminal.read')).toBe(reads)
    await fake.restart()
    await vi.waitFor(() => expect(count(fake, 'terminal.read')).toBeGreaterThan(reads))
  })

  it('stop while hc is absent resolves and stops retrying', async () => {
    const fake = await startFake()
    await fake.stop()
    const real = clientFor(fake)
    let attempts = 0
    const client: HcClient = {
      request: (method, params) => real.request(method, params),
      subscribe(onLine) {
        attempts += 1
        return real.subscribe(onLine)
      },
    }
    const supervisor = supervise(client, { backoffInitialMs: 5000, backoffMaxMs: 5000 })
    supervisor.start()
    await vi.waitFor(() => expect(attempts).toBe(1))
    await supervisor.stop()
    const settled = attempts
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(attempts).toBe(settled)
  })

  it('only ever asks hc for allow-listed read methods', () => {
    expect(allReceived.length).toBeGreaterThan(0)
    for (const method of allReceived) expect(READ_METHODS.has(method)).toBe(true)
  })
})
