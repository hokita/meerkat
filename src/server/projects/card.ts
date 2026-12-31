import type { ProjectCard } from '../../shared/projects.js'

export function card(
  fields: Partial<ProjectCard> & Pick<ProjectCard, 'id' | 'title'>
): ProjectCard {
  return {
    stage: 'dev',
    repo: null,
    pill: null,
    waiting: [],
    plans: [],
    pulls: [],
    worker: null,
    ticket: null,
    link: null,
    date: null,
    ...fields,
  }
}
