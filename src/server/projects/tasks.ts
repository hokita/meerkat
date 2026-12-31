import type { ParseResult } from '../parse-result.js'

export interface TaskRow {
  date: string
  workers: string[]
  repos: string[]
  task: string
  status: string
  pulls: string[]
  plans: string[]
}

const COLUMNS = {
  date: 'date',
  agent: 'agent name',
  repo: 'repo',
  workspace: 'workspace',
  task: 'task',
  status: 'status',
  result: 'result',
} as const

type Column = keyof typeof COLUMNS
type ColumnIndex = Record<Column, number>

const REPO_TOKEN = /^(?:hokita\/)?([a-z0-9][a-z0-9._-]*)$/i
const PULL_LINK = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g
const PLAN_LINK = /https:\/\/claude\.ai\/artifact\/[\w-]+/g
const SEPARATOR_ROW = /^\|[\s:|-]+\|$/
const EMPTY_WORKER = new Set(['', '-'])
const NO_TABLE = 'no table with Date, Agent name, Repo, Workspace, Task, Status and Result columns'

function splitRow(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return inner.split(/(?<!\\)\|/).map((cell) => cell.replaceAll('\\|', '|').trim())
}

function columnIndex(header: string[]): ColumnIndex | null {
  const names = header.map((cell) => cell.toLowerCase())
  const find = (prefix: string): number => names.findIndex((name) => name.startsWith(prefix))
  const index: ColumnIndex = {
    date: find(COLUMNS.date),
    agent: find(COLUMNS.agent),
    repo: find(COLUMNS.repo),
    workspace: find(COLUMNS.workspace),
    task: find(COLUMNS.task),
    status: find(COLUMNS.status),
    result: find(COLUMNS.result),
  }
  return Object.values(index).every((at) => at >= 0) ? index : null
}

function uniqueMatches(text: string, pattern: RegExp): string[] {
  return [...new Set(text.match(pattern) ?? [])]
}

function repoNames(cell: string): string[] {
  return cell
    .split(',')
    .map((token) => REPO_TOKEN.exec(token.trim())?.[1])
    .filter((name): name is string => name !== undefined)
}

function rowFrom(cells: string[], index: ColumnIndex): TaskRow {
  const cell = (column: Column): string => cells[index[column]] ?? ''
  const result = cell('result')
  return {
    date: cell('date'),
    workers: [cell('agent'), cell('workspace')].filter((name) => !EMPTY_WORKER.has(name)),
    repos: repoNames(cell('repo')),
    task: cell('task'),
    status: cell('status').toLowerCase(),
    pulls: uniqueMatches(result, PULL_LINK),
    plans: uniqueMatches(result, PLAN_LINK),
  }
}

export function parseTasks(markdown: string): ParseResult<TaskRow[]> {
  const rows: TaskRow[] = []
  let found = false
  let index: ColumnIndex | null = null
  let width = 0
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) {
      index = null
      continue
    }
    if (SEPARATOR_ROW.test(trimmed)) continue
    const cells = splitRow(trimmed)
    if (index === null) {
      index = columnIndex(cells)
      width = cells.length
      found ||= index !== null
      continue
    }
    if (cells.length >= width) rows.push(rowFrom(cells, index))
  }
  return found ? { ok: true, value: rows } : { ok: false, error: NO_TABLE }
}
