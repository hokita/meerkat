import { describe, expect, it } from 'vitest'
import type { AgentStatus } from '../shared/types.js'
import {
  applyProgress,
  applyQuestion,
  applyReply,
  applyStatusEvent,
  applyTitle,
  boardFromAgents,
  bumpEpoch,
  groupOf,
  expireReplies,
  repoName,
  toView,
} from './board.js'
import type { HcAgent } from './hc/protocol.js'

const HOME = '/Users/u'

function agent(address: string, status: AgentStatus, extra: Partial<HcAgent> = {}): HcAgent {
  return {
    address,
    name: null,
    status,
    statusMs: null,
    app: 'claude-code',
    title: null,
    cwd: '/Users/u/ghq/github.com/example/pigeon',
    where: 'pigeon / 1',
    pid: null,
    stage: null,
    ...extra,
  }
}

function snapshot(agents: HcAgent[]): HcAgent[] {
  return agents
}

describe('groupOf', () => {
  it('maps statuses to groups', () => {
    expect(groupOf('blocked')).toBe('waiting')
    expect(groupOf('done')).toBe('done')
    expect(groupOf('working')).toBe('working')
    expect(groupOf('idle')).toBe('idle')
    expect(groupOf('error')).toBe('waiting')
    expect(groupOf('unknown')).toBe('idle')
  })
})

describe('repoName', () => {
  it('uses the worktree repo directory under the herdr worktrees root', () => {
    expect(repoName('/Users/u/.herdr/worktrees/meerkat/feat-initial-app', HOME)).toBe('meerkat')
  })

  it('uses the cwd basename otherwise', () => {
    expect(repoName('/Users/u/ghq/github.com/example/pigeon', HOME)).toBe('pigeon')
  })

  it('ignores trailing slashes', () => {
    expect(repoName('/Users/u/ghq/github.com/example/pigeon/', HOME)).toBe('pigeon')
  })

  it('does not apply the worktree rule outside the home worktrees root', () => {
    expect(repoName('/other/.herdr/worktrees/meerkat/branch', HOME)).toBe('branch')
  })

  it('returns (unknown) for an empty basename', () => {
    expect(repoName('/', HOME)).toBe('(unknown)')
  })
})

describe('boardFromAgents', () => {
  it('takes an exact since from the core status time', () => {
    const state = boardFromAgents(
      null,
      snapshot([agent('p1', 'done', { statusMs: 700 })]),
      1000,
      HOME
    )
    expect(state.cards.get('p1')).toMatchObject({ since: 700, sinceIsLowerBound: false })
  })

  it('puts an error card in Waiting for you', () => {
    const state = boardFromAgents(null, snapshot([agent('p1', 'error')]), 1000, HOME)
    expect(toView(state).waiting.map((card) => card.address)).toEqual(['p1'])
  })

  it('creates cards with a lower-bound since on the first snapshot', () => {
    const state = boardFromAgents(
      null,
      snapshot([agent('p1', 'working', { title: 'Fix bug' })]),
      1000,
      HOME
    )
    expect(state.cards.get('p1')).toEqual({
      address: 'p1',
      where: 'pigeon / 1',
      name: null,
      repo: 'pigeon',
      title: 'Fix bug',
      status: 'working',
      since: 1000,
      sinceIsLowerBound: true,
      progress: null,
      agent: 'claude-code',
      statusEpoch: 0,
      lastReply: null,
      question: null,
    })
  })

  it('keeps since for unchanged statuses and refreshes other fields', () => {
    const first = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)
    const event = applyStatusEvent(first, { address: 'p1', status: 'working' }, 1500)
    expect(event).toBe(first)
    const second = boardFromAgents(
      first,
      snapshot([agent('p1', 'working', { name: 'renamed', title: 'T' })]),
      2000,
      HOME
    )
    expect(second.cards.get('p1')).toMatchObject({
      since: 1000,
      sinceIsLowerBound: true,
      name: 'renamed',
      title: 'T',
    })
  })

  it('keeps an exact since from an event when the status is unchanged', () => {
    const first = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)
    const evented = applyStatusEvent(first, { address: 'p1', status: 'done' }, 3000)
    const second = boardFromAgents(evented, snapshot([agent('p1', 'done')]), 4000, HOME)
    expect(second.cards.get('p1')).toMatchObject({ since: 3000, sinceIsLowerBound: false })
  })

  it('starts a new status period when the same status has a newer core time', () => {
    const first = boardFromAgents(
      null,
      snapshot([agent('p1', 'blocked', { statusMs: 1000 })]),
      1500,
      HOME
    )
    const replied = applyReply(first, 'p1', 'Sent "1"', 1600)
    const second = boardFromAgents(
      replied,
      snapshot([agent('p1', 'blocked', { statusMs: 3000 })]),
      4000,
      HOME
    )
    expect(second.cards.get('p1')).toMatchObject({
      since: 3000,
      sinceIsLowerBound: false,
      statusEpoch: 1,
      lastReply: null,
    })
    expect(second.nextEpoch).toBe(2)
  })

  it('keeps the status period when the core time is unchanged or missing', () => {
    const first = boardFromAgents(
      null,
      snapshot([agent('p1', 'blocked', { statusMs: 1000 })]),
      1500,
      HOME
    )
    for (const statusMs of [1000, null]) {
      const second = boardFromAgents(
        first,
        snapshot([agent('p1', 'blocked', { statusMs })]),
        4000,
        HOME
      )
      expect(second.cards.get('p1')).toMatchObject({ since: 1000, statusEpoch: 0 })
      expect(second.nextEpoch).toBe(1)
    }
  })

  it('removes terminals that are gone', () => {
    const first = boardFromAgents(
      null,
      snapshot([agent('p1', 'idle'), agent('p2', 'idle')]),
      1000,
      HOME
    )
    const second = boardFromAgents(first, snapshot([agent('p2', 'idle')]), 2000, HOME)
    expect([...second.cards.keys()]).toEqual(['p2'])
  })

  it('resets since when the status changed', () => {
    const first = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)
    const second = boardFromAgents(first, snapshot([agent('p1', 'done')]), 2000, HOME)
    expect(second.cards.get('p1')).toMatchObject({
      status: 'done',
      since: 2000,
      sinceIsLowerBound: true,
    })
  })
})

describe('applyStatusEvent', () => {
  const state = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)

  it('sets an exact since on a status change', () => {
    const next = applyStatusEvent(state, { address: 'p1', status: 'done' }, 5000)
    expect(next.cards.get('p1')).toMatchObject({
      status: 'done',
      since: 5000,
      sinceIsLowerBound: false,
    })
    expect(state.cards.get('p1')?.status).toBe('working')
  })

  it('uses the core status time when it has one', () => {
    const next = applyStatusEvent(state, { address: 'p1', status: 'done', statusMs: 4200 }, 5000)
    expect(next.cards.get('p1')).toMatchObject({ since: 4200, sinceIsLowerBound: false })
  })

  it('returns the same state for unknown terminals and unchanged statuses', () => {
    expect(applyStatusEvent(state, { address: 'nope', status: 'done' }, 5000)).toBe(state)
    expect(applyStatusEvent(state, { address: 'p1', status: 'working' }, 5000)).toBe(state)
  })
})

describe('applyTitle', () => {
  const state = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)

  it('updates the title and keeps status, since and epoch', () => {
    const next = applyTitle(state, 'p1', 'New')
    expect(next.cards.get('p1')).toMatchObject({
      title: 'New',
      status: 'working',
      since: 1000,
      statusEpoch: 0,
    })
    expect(next.nextEpoch).toBe(state.nextEpoch)
  })

  it('returns the same state for an unchanged title or an unknown terminal', () => {
    const titled = applyTitle(state, 'p1', 'T')
    expect(applyTitle(titled, 'p1', 'T')).toBe(titled)
    expect(applyTitle(state, 'nope', 'T')).toBe(state)
  })
})

describe('toView', () => {
  it('groups and orders cards', () => {
    const agents = [
      agent('b1', 'blocked'),
      agent('b2', 'blocked'),
      agent('d1', 'done'),
      agent('d2', 'done'),
      agent('w1', 'working'),
      agent('w2', 'working'),
      agent('i1', 'idle', { name: 'zed' }),
      agent('i2', 'unknown', { name: 'amy' }),
      agent('i4', 'idle'),
      agent('i3', 'idle'),
    ]
    let state = boardFromAgents(null, snapshot(agents), 1000, HOME)
    state = applyStatusEvent(state, { address: 'b1', status: 'done' }, 3000)
    state = applyStatusEvent(state, { address: 'b1', status: 'blocked' }, 3500)
    state = applyStatusEvent(state, { address: 'b2', status: 'done' }, 2000)
    state = applyStatusEvent(state, { address: 'b2', status: 'blocked' }, 2500)
    state = applyStatusEvent(state, { address: 'd1', status: 'blocked' }, 5000)
    state = applyStatusEvent(state, { address: 'd1', status: 'done' }, 5200)
    state = applyStatusEvent(state, { address: 'd2', status: 'blocked' }, 4800)
    state = applyStatusEvent(state, { address: 'd2', status: 'done' }, 4900)
    state = applyStatusEvent(state, { address: 'w1', status: 'idle' }, 4000)
    state = applyStatusEvent(state, { address: 'w1', status: 'working' }, 4500)
    state = applyStatusEvent(state, { address: 'w2', status: 'idle' }, 4600)
    state = applyStatusEvent(state, { address: 'w2', status: 'working' }, 4100)
    const view = toView(state)
    expect(Object.keys(view)).toEqual(['waiting', 'done', 'working', 'idle'])
    expect(view.waiting.map((c) => c.address)).toEqual(['b2', 'b1'])
    expect(view.done.map((c) => c.address)).toEqual(['d2', 'd1'])
    expect(view.working.map((c) => c.address)).toEqual(['w2', 'w1'])
    expect(view.idle.map((c) => c.address)).toEqual(['i3', 'i4', 'i2', 'i1'])
  })

  it('moves a card between Waiting for you and Done', () => {
    let state = boardFromAgents(null, snapshot([agent('p1', 'blocked')]), 1000, HOME)
    state = applyStatusEvent(state, { address: 'p1', status: 'done' }, 2000)
    let view = toView(state)
    expect(view.waiting).toEqual([])
    expect(view.done.map((c) => [c.address, c.since])).toEqual([['p1', 2000]])
    state = applyStatusEvent(state, { address: 'p1', status: 'blocked' }, 3000)
    view = toView(state)
    expect(view.done).toEqual([])
    expect(view.waiting.map((c) => [c.address, c.since])).toEqual([['p1', 3000]])
  })
})

describe('applyProgress', () => {
  const state = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)

  it('new cards start with no progress', () => {
    expect(state.cards.get('p1')?.progress).toBeNull()
  })

  it('first progress is a lower bound', () => {
    const next = applyProgress(state, 'p1', 'hello', 2000)
    expect(next.cards.get('p1')?.progress).toEqual({
      text: 'hello',
      since: 2000,
      sinceIsLowerBound: true,
    })
  })

  it('same text keeps since and returns the same state object', () => {
    const first = applyProgress(state, 'p1', 'hello', 2000)
    const second = applyProgress(first, 'p1', 'hello', 9000)
    expect(second).toBe(first)
    expect(second.cards.get('p1')?.progress?.since).toBe(2000)
  })

  it('changed text resets since exactly', () => {
    const first = applyProgress(state, 'p1', 'hello', 2000)
    const second = applyProgress(first, 'p1', 'world', 5000)
    expect(second.cards.get('p1')?.progress).toEqual({
      text: 'world',
      since: 5000,
      sinceIsLowerBound: false,
    })
  })

  it('unknown pane is ignored', () => {
    expect(applyProgress(state, 'nope', 'hello', 2000)).toBe(state)
  })

  it('snapshot keeps progress of existing cards and drops removed ones', () => {
    const withProgress = applyProgress(
      applyProgress(state, 'p1', 'hello', 2000),
      'p1',
      'hello',
      2500
    )
    const both = boardFromAgents(
      withProgress,
      snapshot([agent('p1', 'working'), agent('p2', 'idle')]),
      3000,
      HOME
    )
    const expected = { text: 'hello', since: 2000, sinceIsLowerBound: true }
    expect(both.cards.get('p1')?.progress).toEqual(expected)
    const evented = applyStatusEvent(both, { address: 'p1', status: 'done' }, 4000)
    expect(evented.cards.get('p1')?.progress).toEqual(expected)
    const dropped = boardFromAgents(evented, snapshot([agent('p2', 'idle')]), 5000, HOME)
    expect([...dropped.cards.keys()]).toEqual(['p2'])
  })
})

describe('applyQuestion', () => {
  const blocked = boardFromAgents(null, snapshot([agent('p1', 'blocked')]), 1000, HOME)

  it('new cards start with no question', () => {
    expect(blocked.cards.get('p1')?.question).toBeNull()
  })

  it('sets the question of a blocked card', () => {
    const next = applyQuestion(blocked, 'p1', 'Bash command: Do you want to proceed?')
    expect(next.cards.get('p1')?.question).toBe('Bash command: Do you want to proceed?')
  })

  it('returns the same state for an unchanged question or an unknown terminal', () => {
    const next = applyQuestion(blocked, 'p1', 'Proceed?')
    expect(applyQuestion(next, 'p1', 'Proceed?')).toBe(next)
    expect(applyQuestion(blocked, 'nope', 'Proceed?')).toBe(blocked)
  })

  it('ignores a question for a card that is not blocked', () => {
    const working = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)
    expect(applyQuestion(working, 'p1', 'Proceed?')).toBe(working)
  })

  it('clears the question when the status changes', () => {
    const asked = applyQuestion(blocked, 'p1', 'Proceed?')
    const moved = applyStatusEvent(asked, { address: 'p1', status: 'working' }, 5000)
    expect(moved.cards.get('p1')?.question).toBeNull()
    const relisted = boardFromAgents(asked, snapshot([agent('p1', 'idle')]), 5000, HOME)
    expect(relisted.cards.get('p1')?.question).toBeNull()
  })

  it('keeps the question across a list with the same status', () => {
    const asked = applyQuestion(blocked, 'p1', 'Proceed?')
    const relisted = boardFromAgents(asked, snapshot([agent('p1', 'blocked')]), 5000, HOME)
    expect(relisted.cards.get('p1')?.question).toBe('Proceed?')
  })
})

describe('statusEpoch', () => {
  it('counts status changes from events and snapshots, not title changes', () => {
    let state = boardFromAgents(null, snapshot([agent('p1', 'working')]), 1000, HOME)
    expect(state.cards.get('p1')?.statusEpoch).toBe(0)
    state = applyTitle(state, 'p1', 'T')
    expect(state.cards.get('p1')?.statusEpoch).toBe(0)
    state = applyStatusEvent(state, { address: 'p1', status: 'blocked' }, 1200)
    expect(state.cards.get('p1')?.statusEpoch).toBe(1)
    state = boardFromAgents(state, snapshot([agent('p1', 'blocked')]), 1300, HOME)
    expect(state.cards.get('p1')?.statusEpoch).toBe(1)
    state = boardFromAgents(state, snapshot([agent('p1', 'idle')]), 1400, HOME)
    expect(state.cards.get('p1')?.statusEpoch).toBe(2)
  })

  it('gives new cards and re-added terminals the next counter value', () => {
    const first = boardFromAgents(null, snapshot([agent('p1', 'idle')]), 1000, HOME)
    const added = boardFromAgents(
      first,
      snapshot([agent('p1', 'idle'), agent('p2', 'idle')]),
      1200,
      HOME
    )
    expect(first.cards.get('p1')?.statusEpoch).toBe(0)
    expect(added.cards.get('p1')?.statusEpoch).toBe(0)
    expect(added.cards.get('p2')?.statusEpoch).toBe(1)
    const removed = boardFromAgents(added, snapshot([agent('p2', 'idle')]), 1300, HOME)
    const back = boardFromAgents(
      removed,
      snapshot([agent('p1', 'idle'), agent('p2', 'idle')]),
      1400,
      HOME
    )
    expect(back.cards.get('p1')?.statusEpoch).toBe(2)
  })

  it('increases strictly across changes on different panes', () => {
    let state = boardFromAgents(
      null,
      snapshot([agent('p1', 'working'), agent('p2', 'working')]),
      1000,
      HOME
    )
    const seen: number[] = [...state.cards.values()].map((card) => card.statusEpoch)
    for (const [address, status] of [
      ['p1', 'idle'],
      ['p2', 'idle'],
      ['p1', 'working'],
    ] as const) {
      state = applyStatusEvent(state, { address, status }, 2000)
      seen.push(state.cards.get(address)?.statusEpoch ?? -1)
    }
    expect(seen).toEqual([0, 1, 2, 3, 4])
  })

  it('continues the counter when seeded from an earlier state after a gap', () => {
    const before = applyStatusEvent(
      boardFromAgents(null, snapshot([agent('p1', 'blocked')]), 1000, HOME),
      { address: 'p1', status: 'working' },
      1100
    )
    const seeded = { cards: new Map(), nextEpoch: before.nextEpoch }
    const after = boardFromAgents(seeded, snapshot([agent('p1', 'blocked')]), 1200, HOME)
    expect(before.cards.get('p1')?.statusEpoch).toBe(1)
    expect(after.cards.get('p1')?.statusEpoch).toBe(2)
  })
})

describe('replies', () => {
  const blocked = boardFromAgents(null, snapshot([agent('p1', 'blocked')]), 1000, HOME)

  it('applyReply records the summary, time and epoch', () => {
    const next = applyReply(blocked, 'p1', 'Yes', 2000)
    expect(next.cards.get('p1')?.lastReply).toEqual({ summary: 'Yes', at: 2000, epoch: 0 })
    expect(applyReply(blocked, 'nope', 'Yes', 2000)).toBe(blocked)
  })

  it('keeps the reply through working and snapshots', () => {
    let state = applyReply(blocked, 'p1', 'Yes', 2000)
    state = applyStatusEvent(state, { address: 'p1', status: 'working' }, 2100)
    expect(state.cards.get('p1')?.lastReply).not.toBeNull()
    state = boardFromAgents(state, snapshot([agent('p1', 'working')]), 2200, HOME)
    expect(state.cards.get('p1')?.lastReply).not.toBeNull()
  })

  it.each(['blocked', 'idle', 'done'] as const)('a later change into %s clears it', (status) => {
    let state = applyReply(blocked, 'p1', 'Yes', 2000)
    state = applyStatusEvent(state, { address: 'p1', status: 'working' }, 2100)
    state = applyStatusEvent(state, { address: 'p1', status }, 2200)
    expect(state.cards.get('p1')?.lastReply).toBeNull()
  })

  it('a snapshot showing a later reply-able status clears it', () => {
    const replied = applyReply(blocked, 'p1', 'Yes', 2000)
    const next = boardFromAgents(replied, snapshot([agent('p1', 'idle')]), 2200, HOME)
    expect(next.cards.get('p1')?.lastReply).toBeNull()
  })

  it('expireReplies drops replies after 600000 ms', () => {
    const replied = applyReply(blocked, 'p1', 'Yes', 2000)
    expect(expireReplies(replied, 2000 + 599_999)).toBe(replied)
    const expired = expireReplies(replied, 2000 + 600_000)
    expect(expired.cards.get('p1')?.lastReply).toBeNull()
  })

  it('bumpEpoch gives the card the next counter value and keeps its reply', () => {
    const replied = applyReply(blocked, 'p1', 'Yes', 2000)
    const bumped = bumpEpoch(replied, 'p1')
    expect(bumped.cards.get('p1')?.statusEpoch).toBe(replied.nextEpoch)
    expect(bumped.nextEpoch).toBe(replied.nextEpoch + 1)
    expect(bumped.cards.get('p1')?.lastReply).toEqual(replied.cards.get('p1')?.lastReply)
    expect(bumped.cards.get('p1')?.since).toBe(replied.cards.get('p1')?.since)
    expect(bumpEpoch(replied, 'nope')).toBe(replied)
  })

  it('a snapshot with the same status after a bump keeps the reply', () => {
    const bumped = bumpEpoch(applyReply(blocked, 'p1', 'Yes', 2000), 'p1')
    const next = boardFromAgents(bumped, snapshot([agent('p1', 'blocked')]), 2200, HOME)
    expect(next.cards.get('p1')?.lastReply).not.toBeNull()
    expect(next.cards.get('p1')?.statusEpoch).toBe(bumped.cards.get('p1')?.statusEpoch)
  })
})
