import { describe, expect, it } from 'vitest'
import { STAGES, type PullChip, type SourceState } from '../shared/projects'
import type { AgentStatus } from '../shared/types'
import {
  pullLabel,
  pullNeedsAttention,
  sourceProblem,
  stageLabel,
  workerLabel,
} from './projectLabels'

function chip(overrides: Partial<PullChip> = {}): PullChip {
  return {
    url: 'https://github.com/hokita/lynx/pull/7',
    number: 7,
    state: 'open',
    draft: false,
    codex: 'waiting',
    ci: 'passing',
    deploy: null,
    ...overrides,
  }
}

describe('pullLabel', () => {
  it.each<[string, Partial<PullChip>, string]>([
    ['unknown to GitHub', { state: null, codex: null, ci: null }, '#7'],
    ['a draft', { draft: true }, '#7 draft'],
    ['failing CI', { ci: 'failing', codex: 'approved' }, '#7 CI failing'],
    ['waiting for Codex', {}, '#7 waiting for Codex'],
    ['approved by Codex', { codex: 'approved' }, '#7 Codex approved'],
    ['with Codex comments', { codex: 'commented' }, '#7 Codex comments'],
    ['merged and deployed', { state: 'merged', codex: null, deploy: 'success' }, '#7 deployed'],
    ['merged and deploying', { state: 'merged', codex: null, deploy: 'running' }, '#7 deploying'],
    [
      'merged with a failed deploy',
      { state: 'merged', codex: null, deploy: 'failed' },
      '#7 deploy failed',
    ],
    ['merged without a deploy', { state: 'merged', codex: null, deploy: 'none' }, '#7 merged'],
  ])('names a pull that is %s', (_name, overrides, label) => {
    expect(pullLabel(chip(overrides))).toBe(label)
  })

  it('marks failing CI and failed deploys for attention only', () => {
    expect(pullNeedsAttention(chip({ ci: 'failing' }))).toBe(true)
    expect(pullNeedsAttention(chip({ state: 'merged', deploy: 'failed' }))).toBe(true)
    expect(pullNeedsAttention(chip())).toBe(false)
  })
})

describe('stageLabel', () => {
  it('names every lane in sentence case', () => {
    expect(STAGES.map(stageLabel)).toEqual(['To do', 'In development', 'Test', 'Review', 'Done'])
  })
})

describe('workerLabel', () => {
  const NOW = 10_000_000
  const chip = (status: AgentStatus, since: number, sinceIsLowerBound = false) => ({
    address: 't4',
    name: 'lynx-search',
    status,
    since,
    sinceIsLowerBound,
  })

  it.each<[AgentStatus, number, string]>([
    ['working', 4 * 60_000, 't4 working · 4m'],
    ['blocked', 2 * 60_000, 't4 waiting for input · 2m'],
    ['error', 30_000, 't4 error · 30s'],
    ['done', 12 * 60_000, 't4 done · 12m ago'],
    ['idle', 65 * 60_000, 't4 idle · 1h 05m ago'],
    ['unknown', 0, 't4 unknown'],
  ])('says a %s worker and how long since its status changed', (status, ago, label) => {
    expect(workerLabel(chip(status, NOW - ago), NOW)).toBe(label)
  })

  it('marks a time Herdr only bounds from below', () => {
    expect(workerLabel(chip('working', NOW - 5 * 60_000, true), NOW)).toBe('t4 working · ≥ 5m')
  })
})

describe('sourceProblem', () => {
  it.each<[SourceState, string | null]>([
    [{ source: 'tasks', state: 'ok', changedAt: 1 }, null],
    [{ source: 'github', state: 'loading' }, null],
    [
      { source: 'tasks', state: 'missing', path: '/o/TASKS.md' },
      'TASKS.md not found at /o/TASKS.md',
    ],
    [
      { source: 'waiting', state: 'missing', path: '/o/WAITING.json' },
      'No waiting list file at /o/WAITING.json',
    ],
    [
      { source: 'waiting', state: 'invalid', error: 'item 1: text must not be empty' },
      'WAITING.json is not valid (item 1: text must not be empty) — showing the last good list',
    ],
    [
      { source: 'tickets', state: 'invalid', error: 'not JSON' },
      'tickets.json is not valid (not JSON) — showing the last good tickets; moves are off until it is fixed',
    ],
    [
      { source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: null },
      'GitHub not reachable (HTTP 502)',
    ],
  ])('describes %j', (source, text) => {
    expect(sourceProblem(source, () => '23:31')).toBe(text)
  })

  it('says how old the shown GitHub data is', () => {
    expect(
      sourceProblem(
        { source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: 5 },
        () => '23:31'
      )
    ).toBe('GitHub not reachable (HTTP 502) — showing data from 23:31')
  })
})
