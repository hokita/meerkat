import { describe, expect, it } from 'vitest'
import type { Deploy } from '../../shared/timeline.js'
import type { RepoEvents } from '../timeline/github-events.js'
import { shaCi, workerStage, type WorkerSignals } from './stages.js'

const QUIET: WorkerSignals = {
  ci: null,
  label: null,
  activity: null,
  kept: false,
  linkedWaiting: false,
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
    [{ ci: 'running' }, 'deploying', 'CI running', 'plain'],
    [{ ci: 'deploying' }, 'deploying', 'deploying', 'plain'],
    [{ ci: 'unseen' }, 'deploying', 'waiting for CI', 'plain'],
    [{ ci: 'failed' }, 'deploying', 'CI failed', 'bad'],
    [{ ci: 'deploy_failed' }, 'deploying', 'deploy failed', 'bad'],
    [{ ci: 'deployed' }, 'done', 'deployed', 'plain'],
    [{ ci: 'passed' }, 'done', 'no deploy', 'plain'],
    [{ label: 'review' }, 'review', 'set by label', 'plain'],
    [{ label: 'pre-deploy' }, 'pre-deploy', 'set by label', 'plain'],
    [{ activity: 'codex' }, 'review', 'Codex review', 'plain'],
    [{ activity: 'codex', kept: true }, 'review', 'Codex reviewed', 'plain'],
    [{ activity: 'checks' }, 'test', 'checks running', 'plain'],
    [{ activity: 'checks', kept: true }, 'test', 'checks ran', 'plain'],
    [{ linkedWaiting: true }, 'dev', null, null],
    [{ status: 'blocked' }, 'dev', 'waiting for you', 'attention'],
    [{ status: 'done' }, 'dev', 'worker done', 'plain'],
    [{ status: 'done', linkedWaiting: true }, 'dev', null, null],
    [{ status: 'idle' }, 'dev', null, null],
    [{}, 'dev', null, null],
  ] as const)('%j is %s', (signals, stage, text, tone) => {
    expect(workerStage({ ...QUIET, ...signals })).toEqual({
      stage,
      pill: text === null ? null : { text, tone },
    })
  })

  it('puts GitHub facts above a label, and a label above what runs locally', () => {
    expect(workerStage({ ...QUIET, ci: 'failed', label: 'done' }).stage).toBe('deploying')
    expect(workerStage({ ...QUIET, label: 'dev', activity: 'codex' }).stage).toBe('dev')
    expect(workerStage({ ...QUIET, activity: 'checks', status: 'blocked' }).stage).toBe('test')
  })
})
