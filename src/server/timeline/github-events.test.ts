import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGhEvents, parseActivityPages, parseRunPages } from './github-events.js'

const DAY = 24 * 60 * 60 * 1000

function activity(id: number, kind: string, after: string, timestamp: string) {
  return { id, activity_type: kind, after, before: 'b0', timestamp, ref: 'refs/heads/main' }
}

function run(
  id: number,
  name: string,
  status: string,
  conclusion: string | null,
  created = '2026-12-29T10:00:00Z'
) {
  return {
    id,
    name,
    status,
    conclusion,
    created_at: created,
    html_url: `https://github.com/hokita/lynx/actions/runs/${id}`,
  }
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

describe('parseRunPages', () => {
  it('keeps only deploy workflows and maps their result', () => {
    const body = JSON.stringify([
      {
        total_count: 5,
        workflow_runs: [
          run(1, 'Deploy Backend', 'completed', 'success'),
          run(2, 'CI', 'completed', 'failure'),
          run(3, 'Deploy Frontend', 'completed', 'failure'),
        ],
      },
      {
        total_count: 5,
        workflow_runs: [
          run(4, 'deploy-api', 'in_progress', null),
          run(5, 'Deploy Frontend', 'completed', 'cancelled'),
        ],
      },
    ])

    const result = parseRunPages(body)

    expect(result).toEqual({
      ok: true,
      value: [
        {
          id: '1',
          at: '2026-12-29T10:00:00Z',
          workflow: 'Deploy Backend',
          result: 'success',
          url: 'https://github.com/hokita/lynx/actions/runs/1',
        },
        {
          id: '3',
          at: '2026-12-29T10:00:00Z',
          workflow: 'Deploy Frontend',
          result: 'failed',
          url: 'https://github.com/hokita/lynx/actions/runs/3',
        },
        {
          id: '4',
          at: '2026-12-29T10:00:00Z',
          workflow: 'deploy-api',
          result: 'running',
          url: 'https://github.com/hokita/lynx/actions/runs/4',
        },
        {
          id: '5',
          at: '2026-12-29T10:00:00Z',
          workflow: 'Deploy Frontend',
          result: 'failed',
          url: 'https://github.com/hokita/lynx/actions/runs/5',
        },
      ],
    })
  })

  it('drops skipped and neutral deploy runs', () => {
    const body = JSON.stringify([
      {
        workflow_runs: [
          run(1, 'Deploy', 'completed', 'skipped'),
          run(2, 'Deploy', 'completed', 'neutral'),
        ],
      },
    ])

    expect(parseRunPages(body)).toEqual({ ok: true, value: [] })
  })

  it('reports pages without workflow runs', () => {
    expect(parseRunPages('[{"message":"Bad credentials"}]')).toMatchObject({ ok: false })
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

  it('asks gh for every page of main activity and push runs since the given time', async () => {
    const log = join(dir, 'calls')
    const gh = await fakeGh(`
printf "%s|" "$@" >> '${log}'; echo >> '${log}'
case "$4" in
  *activity*) echo '[[]]' ;;
  *) echo '[{"workflow_runs":[]}]' ;;
esac`)
    const events = createGhEvents(gh)

    const now = Date.parse('2026-12-30T12:00:00Z')
    await events('hokita/lynx', now - 30 * DAY, now)
    await events('hokita/lynx', now - DAY, now)
    await events('hokita/lynx', now - 3 * DAY, now)

    expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual([
      'api|--paginate|--slurp|repos/hokita/lynx/activity?ref=refs/heads/main&time_period=month&per_page=100|',
      'api|--paginate|--slurp|repos/hokita/lynx/actions/runs?branch=main&event=push&created=>=2026-11-30&per_page=100|',
      'api|--paginate|--slurp|repos/hokita/lynx/activity?ref=refs/heads/main&time_period=day&per_page=100|',
      'api|--paginate|--slurp|repos/hokita/lynx/actions/runs?branch=main&event=push&created=>=2026-12-29&per_page=100|',
      'api|--paginate|--slurp|repos/hokita/lynx/activity?ref=refs/heads/main&time_period=week&per_page=100|',
      'api|--paginate|--slurp|repos/hokita/lynx/actions/runs?branch=main&event=push&created=>=2026-12-27&per_page=100|',
    ])
  })

  it('returns parsed landings and deploys', async () => {
    const gh = await fakeGh(`
case "$4" in
  *activity*) echo '[[{"id":9,"activity_type":"push","after":"abc","timestamp":"2026-12-30T01:00:00Z"}]]' ;;
  *) echo '[{"workflow_runs":[{"id":3,"name":"Deploy","status":"completed","conclusion":"success","created_at":"2026-12-30T01:01:00Z","html_url":"https://x/3"}]}]' ;;
esac`)

    const result = await createGhEvents(gh)(
      'hokita/lynx',
      Date.parse('2026-12-29T12:00:00Z'),
      Date.parse('2026-12-30T12:00:00Z')
    )

    expect(result.landings.map((landing) => landing.id)).toEqual(['9'])
    expect(result.deploys.map((deploy) => deploy.result)).toEqual(['success'])
  })

  it('fails with gh error output or a parse error', async () => {
    await expect(
      createGhEvents(await fakeGh('echo "HTTP 403: rate limit" >&2; exit 1'))('hokita/lynx', 0, DAY)
    ).rejects.toThrow('HTTP 403: rate limit')
    await expect(createGhEvents(await fakeGh('echo "{}"'))('hokita/lynx', 0, DAY)).rejects.toThrow(
      'activity pages are not a list'
    )
  })
})
