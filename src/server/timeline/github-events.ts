import { execFile } from 'node:child_process'
import { isRecord } from '../../shared/guards.js'
import {
  LANDING_KINDS,
  type Deploy,
  type DeployResult,
  type Landing,
  type LandingKind,
} from '../../shared/timeline.js'
import type { ParseResult } from '../projects/waiting.js'

export interface RepoEvents {
  landings: Landing[]
  deploys: Deploy[]
}

export type FetchEvents = (fullName: string, since: number, now: number) => Promise<RepoEvents>

const DAY_MS = 24 * 60 * 60 * 1000
const ACTIVITY_PERIODS = [
  { name: 'day', days: 1 },
  { name: 'week', days: 7 },
  { name: 'month', days: 30 },
] as const
const DEPLOY_WORKFLOW = /deploy/i
const FAILED_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'startup_failure',
  'action_required',
])
const IGNORED_CONCLUSIONS = new Set(['skipped', 'neutral', 'stale'])
const GH_TIMEOUT_MS = 60_000
const GH_MAX_OUTPUT = 64 * 1024 * 1024

type Json = Record<string, unknown>

class InvalidEvents extends Error {}

function record(value: unknown, what: string): Json {
  if (!isRecord(value)) throw new InvalidEvents(`${what} is not an object`)
  return value
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new InvalidEvents(`${what} is not text`)
  return value
}

function id(value: unknown, what: string): string {
  if (typeof value !== 'number') throw new InvalidEvents(`${what} is not a number`)
  return String(value)
}

function pages(body: string, what: string): unknown[] {
  const json: unknown = JSON.parse(body)
  if (!Array.isArray(json)) throw new InvalidEvents(`${what} are not a list`)
  return json
}

function isLandingKind(kind: unknown): kind is LandingKind {
  return LANDING_KINDS.some((known) => known === kind)
}

function landingsOf(body: string, fullName: string): Landing[] {
  return pages(body, 'activity pages').flatMap((page) => {
    if (!Array.isArray(page)) throw new InvalidEvents('activity page is not a list')
    return page.flatMap((entry: unknown): Landing[] => {
      const activity = record(entry, 'activity')
      const kind = activity.activity_type
      if (!isLandingKind(kind)) {
        text(kind, 'activity.activity_type')
        return []
      }
      const sha = text(activity.after, 'activity.after')
      return [
        {
          id: id(activity.id, 'activity.id'),
          at: text(activity.timestamp, 'activity.timestamp'),
          sha,
          kind,
          url: `https://github.com/${fullName}/commit/${sha}`,
        },
      ]
    })
  })
}

function deployResult(run: Json): DeployResult | null {
  if (run.status !== 'completed') return 'running'
  const conclusion = String(run.conclusion)
  if (IGNORED_CONCLUSIONS.has(conclusion)) return null
  return FAILED_CONCLUSIONS.has(conclusion) ? 'failed' : 'success'
}

function deploysOf(body: string): Deploy[] {
  return pages(body, 'run pages').flatMap((page) => {
    const runs = record(page, 'run page').workflow_runs
    if (!Array.isArray(runs)) throw new InvalidEvents('run page has no workflow_runs')
    return runs.flatMap((entry: unknown): Deploy[] => {
      const run = record(entry, 'run')
      const workflow = text(run.name, 'run.name')
      const result = DEPLOY_WORKFLOW.test(workflow) ? deployResult(run) : null
      if (result === null) return []
      return [
        {
          id: id(run.id, 'run.id'),
          at: text(run.created_at, 'run.created_at'),
          workflow,
          result,
          url: text(run.html_url, 'run.html_url'),
        },
      ]
    })
  })
}

function parsed<T>(parse: () => T): ParseResult<T> {
  try {
    return { ok: true, value: parse() }
  } catch (error) {
    if (error instanceof InvalidEvents || error instanceof SyntaxError) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}

export function parseActivityPages(body: string, fullName: string): ParseResult<Landing[]> {
  return parsed(() => landingsOf(body, fullName))
}

export function parseRunPages(body: string): ParseResult<Deploy[]> {
  return parsed(() => deploysOf(body))
}

function ghPages(command: string, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ['api', '--paginate', '--slurp', path],
      { timeout: GH_TIMEOUT_MS, maxBuffer: GH_MAX_OUTPUT },
      (error, stdout, stderr) => {
        if (error === null) resolve(stdout)
        else reject(new Error(stderr.trim() || error.message))
      }
    )
  })
}

function valueOf<T>(result: ParseResult<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function activityPeriod(since: number, now: number): string {
  const period = ACTIVITY_PERIODS.find(({ days }) => now - since <= days * DAY_MS)
  return (period ?? ACTIVITY_PERIODS[ACTIVITY_PERIODS.length - 1]).name
}

export function createGhEvents(command: string): FetchEvents {
  return async (fullName, since, now) => {
    const repo = `repos/${fullName}`
    const activity = await ghPages(
      command,
      `${repo}/activity?ref=refs/heads/main&time_period=${activityPeriod(since, now)}&per_page=100`
    )
    const runs = await ghPages(
      command,
      `${repo}/actions/runs?branch=main&event=push&created=>=${utcDate(since)}&per_page=100`
    )
    return {
      landings: valueOf(parseActivityPages(activity, fullName)),
      deploys: valueOf(parseRunPages(runs)),
    }
  }
}
