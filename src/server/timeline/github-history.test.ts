import { describe, expect, it } from 'vitest'
import { parseHistoryPages } from './github-history.js'

interface Job {
  name: string
  status?: string
  conclusion?: string | null
  startedAt?: string | null
}

interface Suite {
  workflow: string
  event?: string
  runId?: number
  status?: string
  conclusion?: string | null
  createdAt?: string
  branch?: string | null
  moreJobs?: boolean
  jobs: Job[]
}

function suite({
  workflow,
  event = 'push',
  runId = 7,
  status = 'COMPLETED',
  conclusion = 'SUCCESS',
  createdAt = '2026-12-30T01:00:00Z',
  branch = 'main',
  moreJobs = false,
  jobs,
}: Suite) {
  return {
    status,
    conclusion,
    branch: branch === null ? null : { name: branch },
    workflowRun: {
      databaseId: runId,
      event,
      url: `https://github.com/hokita/lynx/actions/runs/${runId}`,
      createdAt,
      workflow: { name: workflow },
    },
    checkRuns: {
      pageInfo: { hasNextPage: moreJobs },
      nodes: jobs.map(
        ({ name, status: jobStatus = 'COMPLETED', conclusion: jobConclusion, startedAt }) => ({
          name,
          status: jobStatus,
          conclusion: jobConclusion === undefined ? 'SUCCESS' : jobConclusion,
          startedAt: startedAt === undefined ? '2026-12-30T01:05:00Z' : startedAt,
        })
      ),
    },
  }
}

function commit(
  oid: string,
  parents: string[],
  message: string,
  suites: unknown[] = [],
  moreParents = false
) {
  return {
    oid,
    message,
    committedDate: '2026-12-30T00:59:00Z',
    url: `https://github.com/hokita/lynx/commit/${oid}`,
    parents: {
      pageInfo: { hasNextPage: moreParents },
      nodes: parents.map((parent) => ({ oid: parent })),
    },
    checkSuites: { nodes: suites },
  }
}

function page(nodes: unknown[]) {
  return { data: { repository: { ref: { target: { history: { nodes } } } } } }
}

function parse(pages: unknown[]) {
  const result = parseHistoryPages(JSON.stringify(pages))
  if (!result.ok) throw new Error(result.error)
  return result.value
}

describe('parseHistoryPages', () => {
  it('reads commits on every page with their parents and first message line', () => {
    const history = parse([
      page([commit('c2', ['c1'], 'Add search\n\nLonger body that is not kept')]),
      page([commit('c1', ['c0', 'b9'], 'Merge branch')]),
    ])

    expect(history.commits).toEqual([
      {
        sha: 'c2',
        parents: ['c1'],
        subject: 'Add search',
        at: '2026-12-30T00:59:00Z',
        url: 'https://github.com/hokita/lynx/commit/c2',
      },
      {
        sha: 'c1',
        parents: ['c0', 'b9'],
        subject: 'Merge branch',
        at: '2026-12-30T00:59:00Z',
        url: 'https://github.com/hokita/lynx/commit/c1',
      },
    ])
  })

  it('turns deploy jobs of a push run into one deploy per target', () => {
    const history = parse([
      page([
        commit('c2', ['c1'], 'Add search', [
          suite({
            workflow: 'CI',
            runId: 7,
            jobs: [
              { name: 'Frontend' },
              { name: 'Deploy backend / build', startedAt: '2026-12-30T01:06:00Z' },
              { name: 'Deploy backend / deploy', startedAt: '2026-12-30T01:04:00Z' },
              { name: 'Deploy frontend', conclusion: 'SKIPPED' },
            ],
          }),
        ]),
      ]),
    ])

    expect(history.deploys).toEqual([
      {
        id: '7:deploy backend',
        at: '2026-12-30T01:04:00Z',
        workflow: 'Deploy backend',
        result: 'success',
        url: 'https://github.com/hokita/lynx/actions/runs/7',
        sha: 'c2',
      },
    ])
  })

  it('takes the workflow name as the target of a deploy workflow', () => {
    const history = parse([
      page([
        commit('c2', ['c1'], 'Add search', [
          suite({ workflow: 'Deploy Frontend', jobs: [{ name: 'build' }, { name: 'deploy' }] }),
        ]),
      ]),
    ])

    expect(history.deploys.map((deploy) => [deploy.id, deploy.workflow])).toEqual([
      ['7:deploy frontend', 'Deploy Frontend'],
    ])
  })

  it('maps failed, cancelled and unfinished deploy jobs', () => {
    const history = parse([
      page([
        commit('c3', ['c2'], 'Three', [
          suite({
            workflow: 'CI',
            runId: 3,
            status: 'IN_PROGRESS',
            conclusion: null,
            jobs: [
              { name: 'Deploy api', status: 'IN_PROGRESS', conclusion: null, startedAt: null },
            ],
          }),
        ]),
        commit('c2', ['c1'], 'Two', [
          suite({
            workflow: 'CI',
            runId: 2,
            jobs: [{ name: 'Deploy api', conclusion: 'CANCELLED' }],
          }),
        ]),
        commit('c1', ['c0'], 'One', [
          suite({
            workflow: 'CI',
            runId: 1,
            jobs: [
              { name: 'Deploy api / build' },
              { name: 'Deploy api / deploy', conclusion: 'FAILURE' },
            ],
          }),
        ]),
      ]),
    ])

    expect(history.deploys.map((deploy) => [deploy.id, deploy.result, deploy.at])).toEqual([
      ['3:deploy api', 'running', '2026-12-30T01:00:00Z'],
      ['2:deploy api', 'failed', '2026-12-30T01:05:00Z'],
      ['1:deploy api', 'failed', '2026-12-30T01:05:00Z'],
    ])
  })

  it('uses the run result of a deploy workflow that has no jobs', () => {
    const history = parse([
      page([
        commit('c2', ['c1'], 'Two', [
          suite({ workflow: 'Deploy', runId: 2, conclusion: 'CANCELLED', jobs: [] }),
        ]),
        commit('c1', ['c0'], 'One', [
          suite({ workflow: 'Deploy', runId: 1, conclusion: 'SKIPPED', jobs: [] }),
        ]),
      ]),
    ])

    expect(history.deploys.map((deploy) => [deploy.id, deploy.result])).toEqual([
      ['2:deploy', 'failed'],
    ])
  })

  it('ignores runs that were not pushes and jobs that are not deploys', () => {
    const history = parse([
      page([
        commit('c2', ['c1'], 'Two', [
          suite({ workflow: 'CI', event: 'pull_request', jobs: [{ name: 'Deploy api' }] }),
          suite({ workflow: 'CI', jobs: [{ name: 'Backend' }, { name: 'Audit / scan' }] }),
          suite({ workflow: 'Nightly', jobs: [{ name: 'Deploy', conclusion: 'NEUTRAL' }] }),
        ]),
      ]),
    ])

    expect(history.deploys).toEqual([])
  })

  it('ignores push runs of other branches, even on a commit that is now on main', () => {
    const history = parse([
      page([
        commit('c2', ['c1'], 'Two', [
          suite({ workflow: 'CI', branch: 'land/search', jobs: [{ name: 'Deploy api' }] }),
          suite({
            workflow: 'CI',
            branch: null,
            status: 'QUEUED',
            conclusion: null,
            jobs: [{ name: 'Deploy web' }],
          }),
        ]),
      ]),
    ])

    expect(history).toMatchObject({ deploys: [], pending: [] })
  })

  it('refuses a merge with more parents than it read', () => {
    const octopus = [page([commit('m', ['a', 'b'], 'Merge', [], true)])]

    expect(parseHistoryPages(JSON.stringify(octopus))).toEqual({
      ok: false,
      error: 'commit m has more parents than Meerkat reads',
    })
  })

  it('refuses a run with more jobs than it read', () => {
    const tooManyJobs = [
      page([commit('c1', ['c0'], 'One', [suite({ workflow: 'CI', moreJobs: true, jobs: [] })])]),
    ]

    expect(parseHistoryPages(JSON.stringify(tooManyJobs))).toEqual({
      ok: false,
      error: 'run 7 has more jobs than Meerkat reads',
    })
  })

  it('lists the commits whose push run is unfinished', () => {
    const done = parse([page([commit('c1', ['c0'], 'One', [suite({ workflow: 'CI', jobs: [] })])])])
    const busy = parse([
      page([
        commit('c1', ['c0'], 'One', [
          suite({ workflow: 'CI', status: 'QUEUED', conclusion: null, jobs: [] }),
        ]),
      ]),
    ])

    expect(done.pending).toEqual([])
    expect(busy.pending).toEqual(['c1'])
  })

  it('lists the commits whose finished push runs passed or failed', () => {
    const history = parse([
      page([
        commit('green', ['c0'], 'Green', [suite({ workflow: 'CI', jobs: [] })]),
        commit('red', ['c0'], 'Red', [
          suite({ workflow: 'CI', jobs: [] }),
          suite({ workflow: 'Lint', runId: 8, conclusion: 'FAILURE', jobs: [] }),
        ]),
        commit('busy', ['c0'], 'Busy', [
          suite({ workflow: 'CI', status: 'IN_PROGRESS', conclusion: null, jobs: [] }),
        ]),
        commit('quiet', ['c0'], 'Quiet', [suite({ workflow: 'CI', event: 'schedule', jobs: [] })]),
      ]),
    ])

    expect(history.passed).toEqual(['green'])
    expect(history.failed).toEqual(['red'])
  })

  it('reads a repo without a main branch as empty', () => {
    expect(parse([{ data: { repository: { ref: null } } }])).toEqual({
      commits: [],
      deploys: [],
      pending: [],
      passed: [],
      failed: [],
    })
  })

  it('reports malformed pages', () => {
    expect(parseHistoryPages('{"data":{}}')).toEqual({
      ok: false,
      error: 'history pages are not a list',
    })
    expect(parseHistoryPages('[{"errors":[{"message":"Bad credentials"}]}]')).toMatchObject({
      ok: false,
    })
    expect(parseHistoryPages('[' + JSON.stringify(page([{ oid: 1 }])) + ']')).toMatchObject({
      ok: false,
    })
    expect(parseHistoryPages('not json')).toMatchObject({ ok: false })
  })
})
