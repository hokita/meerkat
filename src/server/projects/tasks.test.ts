import { describe, expect, it } from 'vitest'
import { parseTasks } from './tasks.js'

function rowsOf(markdown: string) {
  const result = parseTasks(markdown)
  if (!result.ok) throw new Error(result.error)
  return result.value
}

const HEADER = [
  '# Tasks',
  '',
  'Intro text that is not a table.',
  '',
  '| Date | Agent name | Repo | Workspace | Task | Status | Result (PR / notes) |',
  '|---|---|---|---|---|---|---|',
]

function tasksFile(...rows: string[]): string {
  return [...HEADER, ...rows, ''].join('\n')
}

describe('parseTasks', () => {
  it('reads each table row by header name', () => {
    const rows = rowsOf(
      tasksFile(
        '| 2026-12-01 | t9 | hokita/lynx | lynx-search | Add search | running | https://github.com/hokita/lynx/pull/4 |'
      )
    )

    expect(rows).toEqual([
      {
        date: '2026-12-01',
        workers: ['t9', 'lynx-search'],
        repos: ['lynx'],
        task: 'Add search',
        status: 'running',
        pulls: ['https://github.com/hokita/lynx/pull/4'],
        plans: [],
      },
    ])
  })

  it('splits a cell that names several repos and drops tokens that are not repo names', () => {
    const [many, none] = rowsOf(
      tasksFile(
        '| 2026-12-02 | t1 | lynx, hokita/heron | x | Bump | running | |',
        '| 2026-12-02 | t2 | (all apps) | y | Audit | running | |'
      )
    )

    expect(many?.repos).toEqual(['lynx', 'heron'])
    expect(none?.repos).toEqual([])
  })

  it('keeps an escaped pipe inside a cell', () => {
    const [row] = rowsOf(tasksFile('| 2026-12-03 | t3 | lynx | z | Read a \\| b | running | |'))

    expect(row?.task).toBe('Read a | b')
  })

  it('collects claude.ai artifact links as plans and GitHub pull links as pulls', () => {
    const [row] = rowsOf(
      tasksFile(
        '| 2026-12-04 | t4 | lynx | w | Plan it | waiting for user | plan https://claude.ai/artifact/AbC123xyz; PRs https://github.com/hokita/lynx/pull/7, https://github.com/hokita/lynx/pull/8 (merged) |'
      )
    )

    expect(row?.plans).toEqual(['https://claude.ai/artifact/AbC123xyz'])
    expect(row?.pulls).toEqual([
      'https://github.com/hokita/lynx/pull/7',
      'https://github.com/hokita/lynx/pull/8',
    ])
  })

  it('lists each link once', () => {
    const [row] = rowsOf(
      tasksFile(
        '| 2026-12-05 | t5 | lynx | v | Fix | running | https://github.com/hokita/lynx/pull/9 then https://github.com/hokita/lynx/pull/9 again |'
      )
    )

    expect(row?.pulls).toEqual(['https://github.com/hokita/lynx/pull/9'])
  })

  it('normalises the status to lower case and drops empty or dash worker cells', () => {
    const [row] = rowsOf(tasksFile('| 2026-12-06 | (cleanup) | lynx | - | Tidy | Running | |'))

    expect(row?.status).toBe('running')
    expect(row?.workers).toEqual(['(cleanup)'])
  })

  it('accepts a task table that has no rows yet', () => {
    expect(parseTasks(tasksFile())).toEqual({ ok: true, value: [] })
  })

  it.each([
    ['no table', '# Tasks\n\nNothing yet.\n'],
    [
      'a table without a Status column',
      '| Date | Agent name | Repo | Workspace | Task | Result |\n|---|---|---|---|---|---|\n',
    ],
  ])('refuses a file with %s', (_name, markdown) => {
    expect(parseTasks(markdown)).toEqual({
      ok: false,
      error: 'no table with Date, Agent name, Repo, Workspace, Task, Status and Result columns',
    })
  })

  it('skips rows with fewer cells than the header', () => {
    expect(rowsOf(tasksFile('| 2026-12-07 | t7 | lynx |'))).toEqual([])
  })
})
