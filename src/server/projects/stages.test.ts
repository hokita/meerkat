import { describe, expect, it } from 'vitest'
import type { Deploy } from '../../shared/timeline.js'
import type { RepoEvents } from '../timeline/github-events.js'
import { shaCi, taskStage, workerStage, type WorkerSignals } from './stages.js'

const QUIET: WorkerSignals = {
  ci: null,
  label: null,
  activity: null,
  kept: false,
  waitingForUser: false,
  linkedWaiting: false,
  taskDone: false,
  status: 'working',
}

function deploy(sha: string, result: Deploy['result'], id = `${sha}-${result}`): Deploy {
  return { id, at: '2026-12-31T00:00:00Z', workflow: 'Deploy', result, url: 'r', sha }
}

function events(partial: Partial<RepoEvents>): RepoEvents {
  return { landings: [], deploys: [], commits: [], pending: [], passed: [], failed: [], ...partial }
}

describe('shaCi', () => {
  it.each([
    ['unseen', events({})],
    ['running', events({ pending: ['s'] })],
    ['deploying', events({ pending: ['s'], deploys: [deploy('s', 'running')] })],
    ['failed', events({ failed: ['s'] })],
    ['deploy_failed', events({ failed: ['s'], deploys: [deploy('s', 'failed')] })],
    ['deployed', events({ passed: ['s'], deploys: [deploy('s', 'success')] })],
    ['deploy_failed', events({ deploys: [deploy('s', 'success'), deploy('s', 'failed', 'b')] })],
    ['passed', events({ passed: ['s'] })],
    ['unseen', events({ passed: ['other'], deploys: [deploy('other', 'success')] })],
  ] as const)('is %s', (expected, repo) => {
    expect(shaCi(repo, 's')).toBe(expected)
  })

  it('is unseen for a repo Meerkat has not read', () => {
    expect(shaCi(undefined, 's')).toBe('unseen')
  })
})

describe('workerStage', () => {
  it.each([
    [{ ci: 'running' }, 'test', 'CI running', 'plain'],
    [{ ci: 'deploying' }, 'test', 'deploying', 'plain'],
    [{ ci: 'unseen' }, 'test', 'waiting for CI', 'plain'],
    [{ ci: 'failed' }, 'test', 'CI failed', 'bad'],
    [{ ci: 'deploy_failed' }, 'test', 'deploy failed', 'bad'],
    [{ ci: 'deployed' }, 'done', 'deployed', 'plain'],
    [{ ci: 'passed' }, 'done', 'no deploy', 'plain'],
    [{ label: 'review' }, 'review', 'set by label', 'plain'],
    [{ activity: 'codex' }, 'review', 'Codex review', 'plain'],
    [{ activity: 'codex', kept: true }, 'review', 'Codex reviewed', 'plain'],
    [{ activity: 'checks' }, 'test', 'checks running', 'plain'],
    [{ activity: 'checks', kept: true }, 'test', 'checks ran', 'plain'],
    [{ waitingForUser: true }, 'review', 'waiting for you', 'attention'],
    [{ waitingForUser: true, linkedWaiting: true }, 'review', null, null],
    [{ linkedWaiting: true }, 'review', null, null],
    [{ taskDone: true }, 'done', null, null],
    [{ status: 'blocked' }, 'review', 'waiting for you', 'attention'],
    [{ status: 'done' }, 'review', 'worker done', 'plain'],
    [{ status: 'done', taskDone: true }, 'done', null, null],
    [{ status: 'done', linkedWaiting: true }, 'review', null, null],
    [{ status: 'idle' }, 'dev', null, null],
    [{}, 'dev', null, null],
  ] as const)('%j is %s', (signals, stage, text, tone) => {
    expect(workerStage({ ...QUIET, ...signals })).toEqual({
      stage,
      pill: text === null ? null : { text, tone },
    })
  })

  it('puts GitHub facts above a label, and a label above what runs locally', () => {
    expect(workerStage({ ...QUIET, ci: 'failed', label: 'done' }).stage).toBe('test')
    expect(workerStage({ ...QUIET, label: 'dev', activity: 'codex' }).stage).toBe('dev')
    expect(workerStage({ ...QUIET, activity: 'checks', waitingForUser: true }).stage).toBe('test')
  })
})

describe('taskStage', () => {
  it.each([
    ['planned', false, 'todo', null],
    ['queued', false, 'todo', null],
    ['running', false, 'dev', { text: 'no worker', tone: 'plain' }],
    ['blocked', false, 'dev', { text: 'blocked', tone: 'attention' }],
    ['waiting for user', true, 'review', null],
    ['waiting for user', false, 'review', { text: 'waiting for you', tone: 'attention' }],
    ['done', false, 'done', null],
  ] as const)('%s is %s', (status, linked, stage, pill) => {
    expect(taskStage(status, linked)).toEqual({ stage, pill })
  })
})
