import type { ProjectCard, ProjectsView } from '../../shared/projects.js'
import { sessionCardId } from './build.js'

function withoutSessionTitle(card: ProjectCard): ProjectCard {
  const { worker } = card
  if (worker === null || card.id !== sessionCardId(worker.address)) return card
  return { ...card, title: worker.name ?? worker.address }
}

export function remoteView(view: ProjectsView): ProjectsView {
  return {
    ...view,
    lanes: view.lanes.map((lane) => ({ ...lane, cards: lane.cards.map(withoutSessionTitle) })),
  }
}
