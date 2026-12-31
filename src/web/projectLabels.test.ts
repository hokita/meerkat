import { describe, expect, it } from 'vitest'
import { STAGES, type PullChip, type SourceState } from '../shared/projects'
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
  it('names the worker address and status', () => {
    expect(workerLabel({ address: 't4', name: 'lynx-search', status: 'working' })).toBe(
      't4 working'
    )
  })
})

describe('sourceProblem', () => {
  it.each<[SourceState, string | null]>([
    [{ source: 'tasks', state: 'ok', checkedAt: 1 }, null],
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
