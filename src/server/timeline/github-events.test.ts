import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGhEvents, parseActivityPages } from './github-events.js'
import { HISTORY_QUERY } from './github-history.js'

const DAY = 24 * 60 * 60 * 1000

function activity(id: number, kind: string, after: string, timestamp: string) {
  return { id, activity_type: kind, after, before: 'b0', timestamp, ref: 'refs/heads/main' }
}

describe('parseActivityPages', () => {
  it('turns pushes and pull request merges on every page into landings', () => {
    const body = JSON.stringify([
      [activity(2, 'pr_merge', 'abcdef1234', '2026-12-29T10:00:00Z')],
      [activity(1, 'push', '1234567890', '2026-12-28T09:00:00Z')],
    ])

    expect(parseActivityPages(body, 'hokita/lynx')).toEqual({
      ok: true,
      value: [
        {
          id: '2',
          at: '2026-12-29T10:00:00Z',
          sha: 'abcdef1234',
          kind: 'pr_merge',
          url: 'https://github.com/hokita/lynx/commit/abcdef1234',
        },
        {
          id: '1',
          at: '2026-12-28T09:00:00Z',
          sha: '1234567890',
          kind: 'push',
          url: 'https://github.com/hokita/lynx/commit/1234567890',
        },
      ],
    })
  })

  it('keeps force pushes and merges, and drops branch creation and deletion', () => {
    const body = JSON.stringify([
      [
        activity(1, 'force_push', 'a1', '2026-12-29T10:00:00Z'),
        activity(2, 'merge', 'a2', '2026-12-29T10:00:00Z'),
        activity(3, 'branch_creation', 'a3', '2026-12-29T10:00:00Z'),
        activity(4, 'branch_deletion', 'a4', '2026-12-29T10:00:00Z'),
      ],
    ])

    const result = parseActivityPages(body, 'hokita/lynx')

    expect(result.ok && result.value.map((landing) => landing.kind)).toEqual([
      'force_push',
      'merge',
    ])
  })

  it('reports a page that is not a list of activities', () => {
    expect(parseActivityPages('{"message":"Not Found"}', 'hokita/lynx')).toEqual({
      ok: false,
      error: 'activity pages are not a list',
    })
    expect(parseActivityPages('[[{"id":1}]]', 'hokita/lynx')).toMatchObject({ ok: false })
    expect(parseActivityPages('not json', 'hokita/lynx')).toMatchObject({ ok: false })
  })
})

describe('createGhEvents', () => {
  let dir = ''

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'meerkat-gh-events-'))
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

  it('reads 30 days plus the newest commits in full, and only the newest when recent', async () => {
    const log = join(dir, 'calls')
    const gh = await fakeGh(`
printf "%s|" "$1" "$2" "$3" "$4" "$5" "$6" "$7" "$8" "$9" "\${10}" | tr '\\n' ' ' >> '${log}'
echo >> '${log}'
if [ "$2" != graphql ]; then echo '[[]]'
elif [ "$3" = --paginate ]; then echo '[{"data":{"repository":{"ref":null}}}]'
else echo '{"data":{"repository":{"ref":null}}}'
fi`)
    const events = createGhEvents(gh)

    const now = Date.parse('2026-12-30T12:00:00Z')
    await events('hokita/lynx', 'full', now)
    await events('hokita/lynx', 'recent', now)

    expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual([
      'api|--paginate|--slurp|repos/hokita/lynx/activity?ref=refs/heads/main&time_period=month&per_page=100|||||||',
      'api|graphql|--paginate|--slurp|-f|owner=hokita|-f|name=lynx|-f|since=2026-11-30T12:00:00.000Z|',
      expect.stringMatching(/^api\|graphql\|-f\|owner=hokita\|-f\|name=lynx\|-f\|query=/),
      'api|--paginate|--slurp|repos/hokita/lynx/activity?ref=refs/heads/main&time_period=day&per_page=100|||||||',
      expect.stringMatching(/^api\|graphql\|-f\|owner=hokita\|-f\|name=lynx\|-f\|query=/),
    ])
  })

  it('merges the newest commits into a full read, so an old commit pushed now is read', async () => {
    const node = (oid: string, committedDate: string) => ({
      oid,
      message: oid,
      committedDate,
      url: `https://github.com/hokita/lynx/commit/${oid}`,
      parents: { pageInfo: { hasNextPage: false }, nodes: [] },
      checkSuites: { nodes: [] },
    })
    const page = (nodes: unknown[]) => ({
      data: { repository: { ref: { target: { history: { nodes } } } } },
    })
    const windowed = JSON.stringify([page([node('new', '2026-12-30T01:00:00Z')])])
    const newest = JSON.stringify(
      page([node('old', '2026-10-01T00:00:00Z'), node('new', '2026-12-30T01:00:00Z')])
    )
    const gh = await fakeGh(`
if [ "$2" != graphql ]; then echo '[[]]'
elif [ "$3" = --paginate ]; then echo '${windowed}'
else echo '${newest}'
fi`)

    const result = await createGhEvents(gh)('hokita/lynx', 'full', DAY)

    expect(result.commits.map((commit) => commit.sha)).toEqual(['new', 'old'])
  })

  it('sends the history query last', async () => {
    const out = join(dir, 'query')
    const gh = await fakeGh(`
if [ "$2" != graphql ]; then echo '[[]]'; exit; fi
for arg; do last="$arg"; done; printf "%s" "$last" > '${out}'
if [ "$3" = --paginate ]; then echo '[{"data":{"repository":{"ref":null}}}]'
else echo '{"data":{"repository":{"ref":null}}}'
fi`)

    await createGhEvents(gh)('hokita/lynx', 'full', DAY)

    expect(await readFile(out, 'utf8')).toBe(`query=${HISTORY_QUERY}`)
  })

  it('returns parsed landings, commits, deploys and which commits have unfinished runs', async () => {
    const history = {
      data: {
        repository: {
          ref: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc',
                    message: 'Add search',
                    committedDate: '2026-12-30T00:59:00Z',
                    url: 'https://github.com/hokita/lynx/commit/abc',
                    parents: { pageInfo: { hasNextPage: false }, nodes: [] },
                    checkSuites: {
                      nodes: [
                        {
                          status: 'IN_PROGRESS',
                          conclusion: null,
                          branch: { name: 'main' },
                          workflowRun: {
                            databaseId: 3,
                            event: 'push',
                            url: 'https://x/3',
                            createdAt: '2026-12-30T01:00:00Z',
                            workflow: { name: 'CI' },
                          },
                          checkRuns: {
                            pageInfo: { hasNextPage: false },
                            nodes: [
                              {
                                name: 'Deploy / deploy',
                                status: 'COMPLETED',
                                conclusion: 'SUCCESS',
                                startedAt: '2026-12-30T01:01:00Z',
                              },
                            ],
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      },
    }
    const gh = await fakeGh(`
case "$2$3" in
  graphql--paginate) echo '${JSON.stringify([history])}' ;;
  graphql*) echo '${JSON.stringify(history)}' ;;
  *) echo '[[{"id":9,"activity_type":"push","after":"abc","timestamp":"2026-12-30T01:00:00Z"}]]' ;;
esac`)

    const result = await createGhEvents(gh)(
      'hokita/lynx',
      'full',
      Date.parse('2026-12-30T12:00:00Z')
    )

    expect(result.landings.map((landing) => landing.id)).toEqual(['9'])
    expect(result.commits.map((commit) => commit.sha)).toEqual(['abc'])
    expect(result.deploys.map((deploy) => [deploy.id, deploy.result])).toEqual([
      ['3:deploy', 'success'],
    ])
    expect(result.pending).toEqual(['abc'])
  })

  it('fails with gh error output or a parse error', async () => {
    await expect(
      createGhEvents(await fakeGh('echo "HTTP 403: rate limit" >&2; exit 1'))(
        'hokita/lynx',
        'full',
        DAY
      )
    ).rejects.toThrow('HTTP 403: rate limit')
    await expect(
      createGhEvents(await fakeGh('echo "{}"'))('hokita/lynx', 'full', DAY)
    ).rejects.toThrow('activity pages are not a list')
  })
})
