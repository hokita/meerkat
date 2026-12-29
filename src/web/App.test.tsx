import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => vi.unstubAllGlobals())

describe('App', () => {
  it('shows only the projects board, with no session stream, when read-only', async () => {
    const view = { waiting: [], lanes: [], quiet: [], herdr: 'connected', sources: [] }
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(view))))
    const eventSource = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('EventSource', eventSource)

    render(<App access="read-only" />)

    expect(await screen.findByText('No active tasks, pull requests or workers')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Meerkat' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Views' })).toBeNull()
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
})
