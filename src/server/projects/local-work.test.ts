import { describe, expect, it } from 'vitest'
import type { WorkerFacts } from '../supervisor.js'
import type { GitFacts } from './git-state.js'
import { createLocalWork } from './local-work.js'
import { parsePs } from './processes.js'

const WORKER: WorkerFacts = { address: 't1', cwd: '/w/lynx-fix', pid: 10, stage: null }

function setup() {
  let ps = ''
  let git: GitFacts = { head: 'h1', clean: true, pushed: null }
  const cwds: string[] = []
  const work = createLocalWork({
    readProcesses: async () => parsePs(ps),
    readGit: async (cwd) => {
      cwds.push(cwd)
      return git
    },
  })
  return {
    work,
    cwds,
    running: (command: string) => {
      ps = command === '' ? '' : `11 10 ${command}`
    },
    gitIs: (next: Partial<GitFacts>) => {
      git = { ...git, ...next }
    },
  }
}

describe('createLocalWork', () => {
  it('knows nothing about a session it has not read', () => {
    expect(setup().work.current('t1')).toBeNull()
  })

  it('reads the git facts and what runs under each worker', async () => {
    const t = setup()
    t.running('npm test')
    await t.work.refresh([WORKER])
    expect(t.work.current('t1')).toEqual({
      git: { head: 'h1', clean: true, pushed: null },
      activity: 'checks',
      kept: false,
    })
    expect(t.cwds).toEqual(['/w/lynx-fix'])
  })

  it('keeps the last activity while HEAD stays put and the tree stays clean', async () => {
    const t = setup()
    t.running('codex review')
    await t.work.refresh([WORKER])
    t.running('')
    await t.work.refresh([WORKER])
    expect(t.work.current('t1')).toMatchObject({ activity: 'codex', kept: true })
  })

  it('forgets the activity after a new commit or an edit', async () => {
    const t = setup()
    t.running('codex review')
    await t.work.refresh([WORKER])
    t.running('')
    t.gitIs({ clean: false })
    await t.work.refresh([WORKER])
    t.gitIs({ clean: true })
    await t.work.refresh([WORKER])
    expect(t.work.current('t1')).toMatchObject({ activity: null, kept: false })

    t.running('npm test')
    await t.work.refresh([WORKER])
    t.running('')
    t.gitIs({ head: 'h2' })
    await t.work.refresh([WORKER])
    expect(t.work.current('t1')).toMatchObject({ activity: null, kept: false })
  })

  it('drops sessions that are gone and skips process reads for a worker without a pid', async () => {
    const t = setup()
    t.running('npm test')
    await t.work.refresh([{ ...WORKER, pid: null }])
    expect(t.work.current('t1')).toMatchObject({ activity: null })
    await t.work.refresh([])
    expect(t.work.current('t1')).toBeNull()
  })
})
