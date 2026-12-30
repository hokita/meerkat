import { describe, expect, it } from 'vitest'
import { parseGithub } from './github-parse.js'

const HEAD = { oid: 'head1', committedDate: '2026-12-20T10:00:00Z' }
const CODEX_REVIEWER = 'chatgpt-codex-connector'
const CODEX_REACTOR = 'chatgpt-codex-connector[bot]'

interface PullOptions {
  number?: number
  state?: 'OPEN' | 'MERGED'
  isDraft?: boolean
  mergedAt?: string | null
  rollup?: string | null
  reviews?: { login: string; body: string; oid: string }[]
  thumbs?: { login: string; createdAt: string }[]
  suites?: { status: string; conclusion: string | null; event: string; workflow: string }[]
}

function pull(options: PullOptions = {}) {
  const number = options.number ?? 7
  return {
    url: `https://github.com/hokita/lynx/pull/${number}`,
    number,
    title: `Pull ${number}`,
    state: options.state ?? 'OPEN',
    isDraft: options.isDraft ?? false,
    mergedAt: options.mergedAt ?? null,
    commits: {
      nodes: [
        {
          commit: {
            ...HEAD,
            statusCheckRollup:
              options.rollup === null ? null : { state: options.rollup ?? 'SUCCESS' },
          },
        },
      ],
    },
    reviews: {
      nodes: (options.reviews ?? []).map((r) => ({
        author: { login: r.login },
        body: r.body,
        commit: { oid: r.oid },
      })),
    },
    reactions: {
      nodes: (options.thumbs ?? []).map((t) => ({
        createdAt: t.createdAt,
        user: { login: t.login },
      })),
    },
    mergeCommit:
      options.suites === undefined
        ? null
        : {
            checkSuites: {
              nodes: options.suites.map((s) => ({
                status: s.status,
                conclusion: s.conclusion,
                workflowRun: { event: s.event, workflow: { name: s.workflow } },
              })),
            },
          },
  }
}

function response(...pulls: ReturnType<typeof pull>[]) {
  return JSON.stringify({
    data: {
      viewer: {
        repositories: {
          nodes: [
            {
              name: 'lynx',
              nameWithOwner: 'hokita/lynx',
              pushedAt: '2026-12-21T00:00:00Z',
              isArchived: false,
              pullRequests: { nodes: pulls },
            },
          ],
        },
      },
    },
  })
}

function onlyPull(text: string) {
  const result = parseGithub(text)
  if (!result.ok) throw new Error(result.error)
  return result.value.pulls[0]
}

const deploy = (conclusion: string | null, status = 'COMPLETED') => ({
  status,
  conclusion,
  event: 'push',
  workflow: 'Deploy Backend',
})

describe('parseGithub', () => {
  it('lists repos with their last push and flattens pulls with their repo', () => {
    const result = parseGithub(response(pull()))

    expect(result).toEqual({
      ok: true,
      value: {
        repos: [{ name: 'lynx', fullName: 'hokita/lynx', pushedAt: '2026-12-21T00:00:00Z' }],
        pulls: [
          {
            repo: 'lynx',
            url: 'https://github.com/hokita/lynx/pull/7',
            number: 7,
            title: 'Pull 7',
            state: 'open',
            draft: false,
            mergedAt: null,
            codex: 'waiting',
            ci: 'passing',
            deploy: null,
          },
        ],
      },
    })
  })

  it.each<[string, PullOptions, string]>([
    ['no Codex signal', {}, 'waiting'],
    [
      'a Codex thumbs-up after the last commit',
      { thumbs: [{ login: CODEX_REACTOR, createdAt: '2026-12-20T11:00:00Z' }] },
      'approved',
    ],
    [
      'a Codex thumbs-up from before the last commit',
      { thumbs: [{ login: CODEX_REACTOR, createdAt: '2026-12-20T09:00:00Z' }] },
      'waiting',
    ],
    [
      'a thumbs-up from someone else',
      { thumbs: [{ login: 'hokita', createdAt: '2026-12-20T11:00:00Z' }] },
      'waiting',
    ],
    [
      'a clean Codex review of the last commit',
      {
        reviews: [
          {
            login: CODEX_REVIEWER,
            body: "Codex Review: Didn't find any major issues. Nice.",
            oid: 'head1',
          },
        ],
      },
      'approved',
    ],
    [
      'a Codex review with findings on the last commit',
      { reviews: [{ login: CODEX_REVIEWER, body: 'Here are some suggestions.', oid: 'head1' }] },
      'commented',
    ],
    [
      'a Codex review of an older commit',
      { reviews: [{ login: CODEX_REVIEWER, body: 'Here are some suggestions.', oid: 'old' }] },
      'waiting',
    ],
  ])('reads %s on an open pull', (_name, options, codex) => {
    expect(onlyPull(response(pull(options)))?.codex).toBe(codex)
  })

  it.each<[string | null, string | null]>([
    ['SUCCESS', 'passing'],
    ['FAILURE', 'failing'],
    ['ERROR', 'failing'],
    ['PENDING', 'pending'],
    ['EXPECTED', 'pending'],
    [null, null],
  ])('maps check rollup %s to %s', (rollup, ci) => {
    expect(onlyPull(response(pull({ rollup })))?.ci).toBe(ci)
  })

  it.each<[string, PullOptions['suites'], string]>([
    ['no workflow ran', [], 'none'],
    [
      'only CI ran',
      [{ status: 'COMPLETED', conclusion: 'SUCCESS', event: 'push', workflow: 'CI' }],
      'none',
    ],
    [
      'every deploy succeeded',
      [deploy('SUCCESS'), { ...deploy('SUCCESS'), workflow: 'Deploy Frontend' }],
      'success',
    ],
    [
      'a deploy is still running',
      [deploy('SUCCESS'), { ...deploy(null, 'IN_PROGRESS'), workflow: 'Deploy Frontend' }],
      'running',
    ],
    [
      'a deploy failed',
      [deploy('FAILURE'), { ...deploy(null, 'IN_PROGRESS'), workflow: 'Deploy Frontend' }],
      'failed',
    ],
    ['a deploy timed out', [deploy('TIMED_OUT')], 'failed'],
    ['a skipped deploy', [deploy('SKIPPED')], 'none'],
    ['a deploy started by hand', [{ ...deploy('SUCCESS'), event: 'workflow_dispatch' }], 'none'],
  ])('reads a merged pull where %s', (_name, suites, state) => {
    const merged = onlyPull(
      response(pull({ state: 'MERGED', mergedAt: '2026-12-21T00:00:00Z', suites }))
    )

    expect(merged).toMatchObject({ state: 'merged', codex: null, deploy: state })
  })

  it('ignores check suites that belong to no workflow run', () => {
    const text = response(
      pull({ state: 'MERGED', mergedAt: '2026-12-21T00:00:00Z', suites: [deploy('SUCCESS')] })
    )
    const body = JSON.parse(text)
    body.data.viewer.repositories.nodes[0].pullRequests.nodes[0].mergeCommit.checkSuites.nodes.push(
      {
        status: 'QUEUED',
        conclusion: null,
        workflowRun: null,
      }
    )

    expect(onlyPull(JSON.stringify(body))?.deploy).toBe('success')
  })

  it('keeps a repo that was never pushed, with no push time', () => {
    const body = JSON.parse(response(pull()))
    body.data.viewer.repositories.nodes.push({
      name: 'empty',
      nameWithOwner: 'hokita/empty',
      pushedAt: null,
      isArchived: false,
      pullRequests: { nodes: [] },
    })

    const result = parseGithub(JSON.stringify(body))

    expect(result).toMatchObject({
      ok: true,
      value: {
        repos: [
          { name: 'lynx', fullName: 'hokita/lynx', pushedAt: '2026-12-21T00:00:00Z' },
          { name: 'empty', fullName: 'hokita/empty', pushedAt: null },
        ],
      },
    })
  })

  it('leaves out archived repos', () => {
    const body = JSON.parse(response(pull()))
    body.data.viewer.repositories.nodes[0].isArchived = true

    expect(parseGithub(JSON.stringify(body))).toEqual({ ok: true, value: { repos: [], pulls: [] } })
  })

  it('reports GitHub errors', () => {
    expect(parseGithub(JSON.stringify({ errors: [{ message: 'Something went wrong' }] }))).toEqual({
      ok: false,
      error: 'Something went wrong',
    })
  })

  it.each([
    ['text that is not JSON', 'oops'],
    ['a body without data', '{}'],
  ])('refuses %s', (_name, text) => {
    expect(parseGithub(text).ok).toBe(false)
  })

  it('refuses a pull without a number', () => {
    const body = JSON.parse(response(pull()))
    body.data.viewer.repositories.nodes[0].pullRequests.nodes[0].number = 'x'

    expect(parseGithub(JSON.stringify(body)).ok).toBe(false)
  })
})
