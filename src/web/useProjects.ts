import { useEffect, useState } from 'react'
import type { ProjectsView } from '../shared/projects'
import { parseProjects } from './parseProjects'

export const PROJECTS_POLL_MS = 10_000

export type ProjectsState =
  | { state: 'loading' }
  | { state: 'ok'; view: ProjectsView }
  | { state: 'lost'; view: ProjectsView | null }

type FetchProjects = (url: string) => Promise<Response>

async function load(fetchProjects: FetchProjects): Promise<ProjectsView | null> {
  try {
    const response = await fetchProjects('/api/projects')
    return response.ok ? parseProjects(await response.json()) : null
  } catch {
    return null
  }
}

export function useProjects(fetchProjects: FetchProjects = fetch): ProjectsState {
  const [projects, setProjects] = useState<ProjectsState>({ state: 'loading' })

  useEffect(() => {
    let live = true
    async function refresh(): Promise<void> {
      const view = await load(fetchProjects)
      if (!live) return
      setProjects((previous) => {
        if (view !== null) return { state: 'ok', view }
        return { state: 'lost', view: previous.state === 'loading' ? null : previous.view }
      })
    }
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh()
    }
    void refresh()
    const timer = setInterval(() => void refresh(), PROJECTS_POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchProjects])

  return projects
}
