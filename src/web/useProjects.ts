import type { ProjectsView } from '../shared/projects'
import { parseProjects } from './parseProjects'
import { usePolled, type FetchJson, type Polled } from './usePolled'

export const PROJECTS_POLL_MS = 10_000

export type ProjectsState = Polled<ProjectsView>

const projectsInterval = (): number => PROJECTS_POLL_MS

export function useProjects(fetchProjects: FetchJson = fetch): ProjectsState {
  return usePolled('/api/projects', parseProjects, projectsInterval, fetchProjects)
}
