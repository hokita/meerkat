import { execFile } from 'node:child_process'
import { parseGithub, type GithubSnapshot } from './github-parse.js'

export const GITHUB_QUERY = `query {
  viewer {
    repositories(first: 15, ownerAffiliations: OWNER, orderBy: {field: PUSHED_AT, direction: DESC}) {
      nodes {
        name nameWithOwner pushedAt isArchived
        pullRequests(last: 10, states: [OPEN, MERGED], orderBy: {field: UPDATED_AT, direction: ASC}) {
          nodes {
            url number title state isDraft mergedAt
            commits(last: 1) { nodes { commit { oid committedDate statusCheckRollup { state } } } }
            reviews(last: 5) { nodes { author { login } body commit { oid } } }
            reactions(last: 5, content: THUMBS_UP) { nodes { createdAt user { login } } }
            mergeCommit { checkSuites(first: 10) { nodes { status conclusion workflowRun { event workflow { name } } } } }
          }
        }
      }
    }
  }
}`

const GH_TIMEOUT_MS = 30_000
const GH_MAX_OUTPUT = 16 * 1024 * 1024

export function runGhGraphql(command = 'gh'): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ['api', 'graphql', '-f', `query=${GITHUB_QUERY}`],
      { timeout: GH_TIMEOUT_MS, maxBuffer: GH_MAX_OUTPUT },
      (error, stdout, stderr) => {
        if (error === null) resolve(stdout)
        else reject(new Error(stderr.trim() || error.message))
      }
    )
  })
}

export type GithubReading =
  | { state: 'loading' }
  | { state: 'ok'; value: GithubSnapshot; checkedAt: number }
  | { state: 'unreachable'; error: string; value: GithubSnapshot | null; checkedAt: number | null }

export interface GithubSource {
  refresh(): Promise<void>
  current(): GithubReading
}

interface GithubSourceOptions {
  fetch: () => Promise<string>
  now: () => number
}

export function createGithubSource({ fetch, now }: GithubSourceOptions): GithubSource {
  let reading: GithubReading = { state: 'loading' }

  function fail(error: string): void {
    const last = reading.state === 'loading' ? null : reading
    reading = {
      state: 'unreachable',
      error,
      value: last?.value ?? null,
      checkedAt: last?.checkedAt ?? null,
    }
  }

  return {
    async refresh() {
      let body: string
      try {
        body = await fetch()
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error))
        return
      }
      const result = parseGithub(body)
      if (result.ok) reading = { state: 'ok', value: result.value, checkedAt: now() }
      else fail(result.error)
    },
    current: () => reading,
  }
}
