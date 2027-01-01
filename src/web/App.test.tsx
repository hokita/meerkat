import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { StubEventSource } from './stubEventSource'

const projects = {
  waiting: [],
  cards: [],
  projects: ['lynx'],
  hidden: [],
  herdr: 'connected',
  sources: [],
}

beforeEach(() => {
  StubEventSource.instances = []
  vi.stubGlobal('EventSource', StubEventSource)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

function sendProjects(view: unknown): void {
  act(() => {
    for (const source of StubEventSource.instances) {
      if (source.url === '/api/projects/events') source.emit('projects', JSON.stringify(view))
    }
  })
}

describe('App', () => {
  it('shows the projects board and timeline, streaming only projects, when read-only', () => {
    render(<App access="read-only" />)
    sendProjects(projects)

    expect(screen.getByRole('region', { name: 'In development 0' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Meerkat' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Views' })).getAllByRole('link')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Projects', 'Timeline', 'Deploys'])
    expect(StubEventSource.instances.map((source) => source.url)).toEqual(['/api/projects/events'])
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('warns on the read-only board when Herdr is down', () => {
    render(<App access="read-only" />)
    sendProjects({ ...projects, herdr: 'disconnected' })

    expect(
      screen.getByText('Herdr is not reachable — showing last known state')
    ).toBeInTheDocument()
  })

  it('opens the timeline from its tab and fetches it', async () => {
    const timeline = { since: '2026-11-30T00:00:00.000Z', lanes: [], sources: [] }
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(timeline))))
    vi.stubGlobal('fetch', fetch)

    render(<App access="read-only" />)
    await userEvent.click(screen.getByRole('link', { name: 'Timeline' }))

    expect(
      await screen.findByText('Nothing landed, deployed or logged in 7 days')
    ).toBeInTheDocument()
    expect(window.location.search).toBe('?view=timeline')
    expect(fetch).toHaveBeenCalledWith('/api/timeline')
  })

  it('opens deploys from its tab and fetches them', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ deploys: [], sources: [] })))
    )
    vi.stubGlobal('fetch', fetch)

    render(<App access="read-only" />)
    await userEvent.click(screen.getByRole('link', { name: 'Deploys' }))

    expect(await screen.findByText('No deploys in 7 days')).toBeInTheDocument()
    expect(window.location.search).toBe('?view=deploys')
    expect(fetch).toHaveBeenCalledWith('/api/deploys')
  })
})
