import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { DeployEntry, DeploysView, ShippedCommit } from '../shared/deploys'
import { DeploysBoard } from './Deploys'
import type { TimelineFilters } from './timelineFilters'
import type { DeploysState } from './useDeploys'

const at = (day: number, hour = 12, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString()
const NOW = new Date(2026, 11, 30, 15, 20).getTime()
const clock = (ms: number): string => `at ${ms}`

function commit(sha: string, day: number, hour: number, minute = 0): ShippedCommit {
  return {
    sha: `${sha}0000000000`,
    subject: `Subject ${sha}`,
    at: at(day, hour, minute),
    url: `https://github.com/hokita/x/commit/${sha}`,
  }
}

function entry(id: string, parts: Partial<DeployEntry>): DeployEntry {
  return {
    id,
    repo: 'corgi',
    target: 'Deploy backend',
    at: at(30, 10),
    result: 'success',
    url: `https://github.com/hokita/corgi/actions/runs/${id}`,
    commits: [],
    gap: 'none',
    ...parts,
  }
}

const backend = entry('corgi:1', {
  at: at(30, 10, 20),
  commits: [commit('c3', 30, 10, 5), commit('c2', 29, 18)],
})
const failed = entry('lynx:2', {
  repo: 'lynx',
  target: 'Deploy',
  at: at(30, 9, 5),
  result: 'failed',
  commits: [commit('l1', 30, 9)],
})
const running = entry('lynx:3', {
  repo: 'lynx',
  target: 'Deploy',
  at: at(29, 8),
  result: 'running',
  commits: [commit('l0', 29, 7)],
})
const old = entry('corgi:0', { at: at(20, 8), commits: [commit('c0', 20, 7)] })

const view: DeploysView = {
  deploys: [backend, failed, running, old],
  sources: [{ source: 'github', state: 'ok', checkedAt: 2 }],
}

const WEEK: TimelineFilters = { range: '7d', repo: null }

function show(
  deploys: DeploysState = { state: 'ok', view },
  filters: TimelineFilters = WEEK,
  onFilters = vi.fn()
) {
  render(
    <DeploysBoard
      deploys={deploys}
      filters={filters}
      onFilters={onFilters}
      now={NOW}
      clock={clock}
    />
  )
  return onFilters
}

function deployItem(name: RegExp): HTMLElement {
  return screen.getByRole('article', { name })
}

describe('DeploysBoard', () => {
  it('shows one loading line before the first answer', () => {
    show({ state: 'loading' })

    expect(screen.getByRole('status')).toHaveTextContent('Loading deploys')
  })

  it('counts the deploys in the period in the heading', () => {
    show()

    expect(
      screen.getByRole('heading', { name: '3 deploys in 7 days, 1 failed' })
    ).toBeInTheDocument()
  })

  it('groups deploys by day, newest first', () => {
    show()

    const days = screen.getAllByRole('heading', { level: 3 }).map((day) => day.textContent)
    expect(days).toEqual(['Wed Dec 30', 'Tue Dec 29'])
    const items = screen.getAllByRole('article').map((item) => item.getAttribute('aria-label'))
    expect(items).toEqual([
      'corgi Deploy backend at 10:20, succeeded',
      'lynx Deploy at 09:05, failed',
      'lynx Deploy at 08:00, running',
    ])
  })

  it('lists the commits a deploy shipped with links, subjects and times', () => {
    show()

    const item = deployItem(/^corgi Deploy backend/)
    expect(within(item).getByRole('link', { name: 'Run' })).toHaveAttribute(
      'href',
      'https://github.com/hokita/corgi/actions/runs/corgi:1'
    )
    const rows = within(item)
      .getAllByRole('listitem')
      .map((row) => row.textContent)
    expect(rows).toEqual(['c300000Subject c310:05', 'c200000Subject c2Dec 29'])
    expect(within(item).getByRole('link', { name: 'c300000' })).toHaveAttribute(
      'href',
      'https://github.com/hokita/x/commit/c3'
    )
  })

  it('says a failed deploy is not live and a running one is running', () => {
    show()

    expect(within(deployItem(/^lynx Deploy at 09:05/)).getByText('Failed, not live')).toBeVisible()
    expect(within(deployItem(/^lynx Deploy at 08:00/)).getByText('Running')).toBeVisible()
    expect(within(deployItem(/^corgi Deploy backend/)).getByText('Succeeded')).toBeVisible()
  })

  it('folds a long range after five commits and unfolds it on request', async () => {
    const commits = [1, 2, 3, 4, 5, 6, 7].map((n) => commit(`a${n}`, 30, 10 - n / 10))
    show({ state: 'ok', view: { ...view, deploys: [entry('corgi:9', { commits })] } })
    const item = deployItem(/^corgi/)
    expect(within(item).getAllByRole('listitem')).toHaveLength(5)

    await userEvent.click(within(item).getByRole('button', { name: 'Show 2 more commits' }))

    expect(within(item).getAllByRole('listitem')).toHaveLength(7)
    await userEvent.click(within(item).getByRole('button', { name: 'Show fewer commits' }))
    expect(within(item).getAllByRole('listitem')).toHaveLength(5)
  })

  it('says why commits are missing, or that there were none', () => {
    const deploys = [
      entry('corgi:7', { at: at(30, 7), gap: 'no-earlier-deploy', commits: [commit('n', 30, 6)] }),
      entry('corgi:6', { at: at(30, 6), gap: 'missing-commits', commits: [commit('m', 30, 5)] }),
      entry('corgi:5', { at: at(30, 5) }),
    ]
    show({ state: 'ok', view: { ...view, deploys } })

    expect(
      within(deployItem(/at 07:00/)).getByText(
        'Earlier commits not listed: no earlier deploy of Deploy backend in the last 30 days.'
      )
    ).toBeVisible()
    expect(
      within(deployItem(/at 06:00/)).getByText(
        'Some commits are not listed: they are older than 30 days or no longer on main.'
      )
    ).toBeVisible()
    expect(
      within(deployItem(/at 05:00/)).getByText('No new commits since the last deploy')
    ).toBeVisible()
  })

  it('shows only the chosen repo and period', () => {
    show(undefined, { range: 'today', repo: 'lynx' })

    expect(screen.getAllByRole('article').map((item) => item.getAttribute('aria-label'))).toEqual([
      'lynx Deploy at 09:05, failed',
    ])
  })

  it('offers the repos that deployed, and the chosen one, and reports a change', async () => {
    const onFilters = show(undefined, { range: '7d', repo: 'meerkat' })

    const select = screen.getByRole('combobox', { name: 'Repo' })
    const options = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent)
    expect(options).toEqual(['All repos', 'corgi', 'lynx', 'meerkat'])
    expect(screen.getByText('No deploys in 7 days for meerkat')).toBeInTheDocument()

    await userEvent.selectOptions(select, 'lynx')
    expect(onFilters).toHaveBeenCalledWith({ range: '7d', repo: 'lynx' })
    await userEvent.click(screen.getByRole('button', { name: '30 days' }))
    expect(onFilters).toHaveBeenCalledWith({ range: '30d', repo: 'meerkat' })
  })

  it('keeps the list and shows a banner when GitHub cannot be read', () => {
    show({
      state: 'ok',
      view: {
        ...view,
        sources: [{ source: 'github', state: 'unreachable', error: 'HTTP 502', checkedAt: 2 }],
      },
    })

    expect(screen.getByText(/GitHub/, { selector: '.banner' })).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  it('says when GitHub is still being read', () => {
    show({
      state: 'ok',
      view: { deploys: [], sources: [{ source: 'github', state: 'loading' }] },
    })

    expect(screen.getByRole('status')).toHaveTextContent('Reading deploys from GitHub')
  })
})
