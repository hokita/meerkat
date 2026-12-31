import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseStatus, pushedCandidate, readGitFacts } from './git-state.js'

const SHA = 'a'.repeat(40)

function status(lines: string[]): string {
  return [`# branch.oid ${SHA}`, ...lines].join('\n')
}

describe('parseStatus', () => {
  it('reads branch, upstream, ahead and tracked changes', () => {
    expect(
      parseStatus(
        status([
          '# branch.head stage-lanes',
          '# branch.upstream origin/main',
          '# branch.ab +2 -1',
          '1 .M N... 100644 100644 100644 x y src/a.ts',
          '? notes.txt',
        ])
      )
    ).toEqual({ oid: SHA, branch: 'stage-lanes', upstream: 'origin/main', ahead: 2, dirty: true })
  })

  it('does not count untracked files as changes', () => {
    expect(
      parseStatus(
        status([
          '# branch.head x',
          '# branch.upstream origin/main',
          '# branch.ab +0 -0',
          '? out.png',
        ])
      )
    ).toMatchObject({ dirty: false, ahead: 0 })
  })

  it('reads a detached head and a branch without upstream', () => {
    expect(parseStatus(status(['# branch.head (detached)']))).toMatchObject({
      branch: null,
      upstream: null,
      ahead: null,
    })
  })
})

describe('pushedCandidate', () => {
  const base = { oid: SHA, branch: 'fix', upstream: 'origin/main', ahead: 0, dirty: false }

  it('accepts a clean task branch with nothing ahead of origin/main', () => {
    expect(pushedCandidate(base)).toBe(true)
  })

  it('ignores a branch tracking origin/master, since CI history is read for main only', () => {
    expect(pushedCandidate({ ...base, upstream: 'origin/master' })).toBe(false)
  })

  it.each([
    ['main itself', { branch: 'main' }],
    ['a detached head', { branch: null }],
    ['unpushed commits', { ahead: 1 }],
    ['uncommitted changes', { dirty: true }],
    ['another upstream', { upstream: 'origin/fix' }],
    ['no upstream', { upstream: null, ahead: null }],
  ])('rejects %s', (_, change) => {
    expect(pushedCandidate({ ...base, ...change })).toBe(false)
  })
})

describe('readGitFacts', () => {
  let dir: string | null = null

  afterEach(async () => {
    if (dir !== null) await rm(dir, { recursive: true, force: true })
    dir = null
  })

  function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', ['-C', cwd, ...args], {
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.invalid',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.invalid',
      },
    })
      .toString()
      .trim()
  }

  async function repoWithWorktree(): Promise<{ origin: string; work: string }> {
    dir = await mkdtemp(join(tmpdir(), 'meerkat-git-'))
    const origin = join(dir, 'origin')
    const clone = join(dir, 'clone')
    const work = join(dir, 'work')
    execFileSync('git', ['init', '-q', '-b', 'main', origin])
    await writeFile(join(origin, 'a.txt'), 'a')
    git(origin, 'add', '.')
    git(origin, 'commit', '-qm', 'first')
    git(origin, 'config', 'receive.denyCurrentBranch', 'ignore')
    execFileSync('git', ['clone', '-q', origin, clone])
    git(clone, 'worktree', 'add', '-q', '-b', 'fix', work, 'origin/main')
    return { origin, work }
  }

  it('says a fresh branch is not pushed', async () => {
    const { work } = await repoWithWorktree()
    expect(await readGitFacts(work)).toEqual({
      head: git(work, 'rev-parse', 'HEAD'),
      clean: true,
      pushed: null,
    })
  })

  it('says unpushed work is not pushed', async () => {
    const { work } = await repoWithWorktree()
    await writeFile(join(work, 'b.txt'), 'b')
    git(work, 'add', '.')
    git(work, 'commit', '-qm', 'second')
    await writeFile(join(work, 'a.txt'), 'changed')
    expect(await readGitFacts(work)).toEqual({
      head: git(work, 'rev-parse', 'HEAD'),
      clean: false,
      pushed: null,
    })
  })

  it('gives the SHA once the branch is pushed to main', async () => {
    const { work } = await repoWithWorktree()
    await writeFile(join(work, 'b.txt'), 'b')
    git(work, 'add', '.')
    git(work, 'commit', '-qm', 'second')
    git(work, 'push', '-q', 'origin', 'HEAD:main')
    const head = git(work, 'rev-parse', 'HEAD')
    expect(await readGitFacts(work)).toEqual({ head, clean: true, pushed: head })
  })

  it('gives nothing for a folder that is not a repository', async () => {
    dir = await mkdtemp(join(tmpdir(), 'meerkat-git-'))
    expect(await readGitFacts(dir)).toEqual({ head: null, clean: false, pushed: null })
  })
})
