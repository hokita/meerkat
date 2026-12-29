import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createRepoResolver } from './worktree.js'

const run = promisify(execFile)
let root = ''

async function git(cwd: string, ...args: string[]): Promise<void> {
  await run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd })
}

async function repo(name: string): Promise<string> {
  const dir = join(root, name)
  await mkdir(dir)
  await git(dir, 'init', '-q', '-b', 'main')
  await git(dir, 'commit', '-q', '--allow-empty', '-m', 'start')
  return dir
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'meerkat-worktree-'))
  const lynx = await repo('lynx')
  await repo('lynx-tools')
  await git(lynx, 'worktree', 'add', '-q', join(root, 'lynx-feature-x'), '-b', 'feature-x')
  await mkdir(join(root, 'notes'))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('createRepoResolver', () => {
  it('maps a worktree folder to the repo that owns it', async () => {
    const resolver = createRepoResolver({ root })

    await resolver.refresh(['lynx-feature-x'])

    expect(resolver.repoOf('lynx-feature-x')).toBe('lynx')
  })

  it.each([
    ['a separate repo whose name starts with another repo name', 'lynx-tools'],
    ['a main checkout', 'lynx'],
    ['a folder that is not a git repo', 'notes'],
    ['a folder that does not exist', 'gone'],
    ['a name that leaves the root', '../lynx-feature-x'],
  ])('keeps %s as it is', async (_name, folder) => {
    const resolver = createRepoResolver({ root })

    await resolver.refresh([folder])

    expect(resolver.repoOf(folder)).toBe(folder)
  })

  it('answers with the folder name before a refresh has looked it up', () => {
    expect(createRepoResolver({ root }).repoOf('lynx-feature-x')).toBe('lynx-feature-x')
  })
})
