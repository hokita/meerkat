import { execFile } from 'node:child_process'

export interface GitFacts {
  head: string | null
  clean: boolean
  pushed: string | null
}

const NO_GIT: GitFacts = { head: null, clean: false, pushed: null }

export interface GitStatus {
  oid: string | null
  branch: string | null
  upstream: string | null
  ahead: number | null
  dirty: boolean
}

const GIT_TIMEOUT_MS = 5000
const MAIN_BRANCHES = new Set(['main', 'master'])
const MAIN_UPSTREAMS = new Set(['origin/main', 'origin/master'])
const HEADER = /^# branch\.(\S+) (.*)$/
const AHEAD = /^\+(\d+) -\d+$/
const DETACHED = '(detached)'
const UNTRACKED = '? '
const IGNORED = '! '

export function parseStatus(text: string): GitStatus {
  const status: GitStatus = { oid: null, branch: null, upstream: null, ahead: null, dirty: false }
  for (const line of text.split('\n')) {
    const header = HEADER.exec(line)
    if (header === null) {
      const change = line !== '' && !line.startsWith(UNTRACKED) && !line.startsWith(IGNORED)
      status.dirty ||= change
      continue
    }
    const [, key, value = ''] = header
    if (key === 'oid') status.oid = value
    if (key === 'head') status.branch = value === DETACHED ? null : value
    if (key === 'upstream') status.upstream = value
    const ahead = key === 'ab' ? AHEAD.exec(value) : null
    if (ahead !== null) status.ahead = Number(ahead[1])
  }
  return status
}

export function pushedCandidate(status: GitStatus): boolean {
  return (
    status.branch !== null &&
    !MAIN_BRANCHES.has(status.branch) &&
    status.upstream !== null &&
    MAIN_UPSTREAMS.has(status.upstream) &&
    status.ahead === 0 &&
    !status.dirty
  )
}

function git(cwd: string, args: readonly string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['-C', cwd, ...args], { timeout: GIT_TIMEOUT_MS }, (error, stdout) =>
      resolve(error === null ? stdout : null)
    )
  })
}

async function creationOf(cwd: string, branch: string): Promise<string | null> {
  const log = await git(cwd, ['reflog', 'show', '--format=%H', `refs/heads/${branch}`])
  const shas = (log ?? '').split('\n').filter((line) => line !== '')
  return shas.at(-1) ?? null
}

export async function readGitFacts(cwd: string): Promise<GitFacts> {
  const text = await git(cwd, ['status', '--porcelain=v2', '--branch'])
  const status = text === null ? null : parseStatus(text)
  if (status === null || status.oid === null) return NO_GIT
  const facts = { head: status.oid, clean: !status.dirty, pushed: null }
  if (status.branch === null || !pushedCandidate(status)) return facts
  const created = await creationOf(cwd, status.branch)
  return created === null || created === status.oid ? facts : { ...facts, pushed: status.oid }
}
