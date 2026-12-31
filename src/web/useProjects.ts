import { useEffect, useState } from 'react'
import type { ProjectsView } from '../shared/projects'
import { openEventStream } from './eventStream'
import { parseProjects } from './parseProjects'
import type { Polled } from './usePolled'

export type ProjectsState = Polled<ProjectsView>

const PROJECTS_EVENTS = '/api/projects/events'

function lost(previous: ProjectsState): ProjectsState {
  return { state: 'lost', view: previous.state === 'loading' ? null : previous.view }
}

export function useProjects(): ProjectsState {
  const [projects, setProjects] = useState<ProjectsState>({ state: 'loading' })

  useEffect(
    () =>
      openEventStream(PROJECTS_EVENTS, {
        onOpen: () => undefined,
        onLost: () => setProjects(lost),
        events: {
          projects: (data) => {
            const view = parseProjects(data)
            if (view !== null) setProjects({ state: 'ok', view })
          },
        },
      }),
    []
  )

  return projects
}
