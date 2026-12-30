import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('App', () => {
  it('shows the projects board and timeline, with no session stream, when read-only', async () => {
    const view = { waiting: [], lanes: [], quiet: [], herdr: 'connected', sources: [] }
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(view))))
    const eventSource = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('EventSource', eventSource)

    render(<App access="read-only" />)

    expect(await screen.findByText('No active tasks, pull requests or workers')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Meerkat' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Views' })).getAllByRole('link')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Projects', 'Timeline', 'Deploys'])
    expect(fetch).toHaveBeenCalledWith('/api/projects')
    expect(eventSource).not.toHaveBeenCalled()
  })
  it('warns on the read-only board when Herdr is down', async () => {
    const view = { waiting: [], lanes: [], quiet: [], herdr: 'disconnected', sources: [] }
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(view))))

    render(<App access="read-only" />)

    expect(
      await screen.findByText('Herdr is not reachable — showing last known state')
    ).toBeInTheDocument()
  })

  it('opens the timeline from its tab and fetches it', async () => {
    const timeline = { since: '2026-11-30T00:00:00.000Z', lanes: [], sources: [] }
    const projects = { waiting: [], lanes: [], quiet: [], herdr: 'connected', sources: [] }
    const fetch = vi.fn((url: string) =>
      Promise.resolve(new Response(JSON.stringify(url === '/api/timeline' ? timeline : projects)))
    )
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
    const deploys = { deploys: [], sources: [] }
    const projects = { waiting: [], lanes: [], quiet: [], herdr: 'connected', sources: [] }
    const fetch = vi.fn((url: string) =>
      Promise.resolve(new Response(JSON.stringify(url === '/api/deploys' ? deploys : projects)))
    )
    vi.stubGlobal('fetch', fetch)

    render(<App access="read-only" />)
    await userEvent.click(screen.getByRole('link', { name: 'Deploys' }))

    expect(await screen.findByText('No deploys in 7 days')).toBeInTheDocument()
    expect(window.location.search).toBe('?view=deploys')
    expect(fetch).toHaveBeenCalledWith('/api/deploys')
  })
})
