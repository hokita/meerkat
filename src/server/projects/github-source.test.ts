import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGithubSource, GITHUB_QUERY, runGhGraphql } from './github-source.js'

const SNAPSHOT_BODY = JSON.stringify({
  data: {
    viewer: {
      repositories: {
        nodes: [
          {
            name: 'lynx',
            nameWithOwner: 'hokita/lynx',
            pushedAt: '2026-12-21T00:00:00Z',
            isArchived: false,
            pullRequests: { nodes: [] },
          },
        ],
      },
    },
  },
})

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'meerkat-gh-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function fakeGh(script: string): Promise<string> {
  const path = join(dir, 'gh')
  await writeFile(path, `#!/bin/sh\n${script}\n`)
  await chmod(path, 0o755)
  return path
}

describe('runGhGraphql', () => {
  it('runs gh api graphql with the fixed query and returns its output', async () => {
    const gh = await fakeGh('printf "%s|" "$@"')

    const output = await runGhGraphql(gh)

    expect(output).toBe(`api|graphql|-f|query=${GITHUB_QUERY}|`)
  })

  it('fails with gh error output when gh exits non-zero', async () => {
    const gh = await fakeGh('echo "HTTP 502" >&2; exit 1')

    await expect(runGhGraphql(gh)).rejects.toThrow('HTTP 502')
  })
})

describe('createGithubSource', () => {
  it('starts as loading', () => {
    const source = createGithubSource({ fetch: async () => SNAPSHOT_BODY, now: () => 1 })

    expect(source.current()).toEqual({ state: 'loading' })
  })

  it('holds the parsed snapshot after a refresh', async () => {
    const source = createGithubSource({ fetch: async () => SNAPSHOT_BODY, now: () => 9 })

    await source.refresh()

    expect(source.current()).toEqual({
      state: 'ok',
      checkedAt: 9,
      value: {
        repos: [{ name: 'lynx', fullName: 'hokita/lynx', pushedAt: '2026-12-21T00:00:00Z' }],
        pulls: [],
      },
    })
  })

  it('keeps the last good snapshot and its time when gh fails', async () => {
    let fail = false
    const source = createGithubSource({
      fetch: async () => {
        if (fail) throw new Error('HTTP 502')
        return SNAPSHOT_BODY
      },
      now: () => 9,
    })
    await source.refresh()

    fail = true
    await source.refresh()

    expect(source.current()).toMatchObject({
      state: 'unreachable',
      error: 'HTTP 502',
      checkedAt: 9,
    })
    expect(source.current()).toHaveProperty('value.repos.0.name', 'lynx')
  })

  it('reports a body it cannot read', async () => {
    const source = createGithubSource({ fetch: async () => '{}', now: () => 1 })

    await source.refresh()

    expect(source.current()).toEqual({
      state: 'unreachable',
      error: 'data is not an object',
      value: null,
      checkedAt: null,
    })
  })
})
