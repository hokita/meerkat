import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeTerminal, startFakeHc, type FakeHc } from '../../test-support/fake-hc.js'
import { createHcClient } from './hc/client.js'
import type { HcAgent } from './hc/protocol.js'
import { createHcSession, type HcSession, type ReceivedStatus } from './hc-session.js'

const sessions: HcSession[] = []
const fakes: FakeHc[] = []

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.stop()
  for (const fake of fakes.splice(0)) await fake.stop()
})

function idle(address: string) {
  return fakeTerminal({ address, status: { app: 'claude-code', state: 'idle' } })
}

async function startFake(): Promise<FakeHc> {
  const fake = await startFakeHc({ terminals: [idle('t1')] })
  fakes.push(fake)
  return fake
}

interface Recorded {
  snapshots: string[][]
  statuses: ReceivedStatus[]
  titles: Array<[string, string | null]>
  outages: number
  logs: string[]
}

function start(fake: FakeHc, known: (address: string) => boolean) {
  const recorded: Recorded = { snapshots: [], statuses: [], titles: [], outages: 0, logs: [] }
  const session = createHcSession({
    client: createHcClient({ socketPath: fake.socketPath }),
    now: () => 1000,
    debounceMs: 5,
    reconcileMs: 60_000,
    silenceMs: 60_000,
    backoffInitialMs: 10,
    backoffMaxMs: 40,
    log: (message) => recorded.logs.push(message),
    onSnapshot: (agents: readonly HcAgent[]) => {
      recorded.snapshots.push(agents.map((agent) => agent.address))
    },
    onStatus: (status) => {
      recorded.statuses.push(status)
      return known(status.address)
    },
    onTitle: (address, title) => recorded.titles.push([address, title]),
    onOutage: () => {
      recorded.outages += 1
    },
  })
  sessions.push(session)
  session.start()
  return recorded
}

function lists(fake: FakeHc): number {
  return fake.received.filter((request) => request.method === 'terminal.list').length
}

describe('createHcSession', () => {
  it('hands the first snapshot to onSnapshot', async () => {
    const fake = await startFake()
    const recorded = start(fake, () => true)
    await vi.waitFor(() => expect(recorded.snapshots).toEqual([['t1']]))
  })

  it('lists again when a status arrives for an address onStatus does not know', async () => {
    const fake = await startFake()
    const recorded = start(fake, (address) => address === 't1')
    await vi.waitFor(() => expect(recorded.snapshots).toHaveLength(1))
    const before = lists(fake)
    fake.setTerminals([idle('t1'), idle('t9')])
    fake.pushStatus('t9', 'working')
    await vi.waitFor(() => expect(recorded.snapshots.at(-1)).toEqual(['t1', 't9']))
    expect(lists(fake)).toBeGreaterThan(before)
    expect(recorded.statuses.map((status) => status.address)).toContain('t9')
  })

  it('stamps statuses with the time they were received', async () => {
    const fake = await startFake()
    const recorded = start(fake, () => true)
    await vi.waitFor(() => expect(recorded.snapshots).toHaveLength(1))
    fake.pushStatus('t1', 'working')
    await vi.waitFor(() =>
      expect(recorded.statuses).toEqual([
        expect.objectContaining({ address: 't1', receivedAt: 1000 }),
      ])
    )
  })

  it('calls onOutage on every failed attempt and logs the outage once', async () => {
    const fake = await startFake()
    const recorded = start(fake, () => true)
    await vi.waitFor(() => expect(recorded.snapshots).toHaveLength(1))
    await fake.stop()
    await vi.waitFor(() => expect(recorded.outages).toBeGreaterThanOrEqual(2))
    expect(recorded.logs).toHaveLength(1)
    await fake.restart()
    await vi.waitFor(() => expect(recorded.snapshots).toHaveLength(2))
  })
})
