import { PROJECT_STATUSES, type Lane, type ProjectCard } from '../../shared/projects.js'

export interface Placed {
  repo: string | null
  card: ProjectCard
}

function byStatusThenNewest(a: ProjectCard, b: ProjectCard): number {
  const rank = (card: ProjectCard): number => PROJECT_STATUSES.indexOf(card.status)
  return rank(a) - rank(b) || (b.date ?? '').localeCompare(a.date ?? '')
}

function laneKey(lane: Lane): [number, number, number, string] {
  const latest = lane.cards.reduce(
    (max, card) => ((card.date ?? '') > max ? (card.date ?? '') : max),
    ''
  )
  return [
    lane.repo === null ? 1 : 0,
    lane.cards.some((card) => card.waiting.length > 0) ? 0 : 1,
    lane.cards.some((card) => card.status === 'blocked') ? 0 : 1,
    latest,
  ]
}

function compareLanes(a: Lane, b: Lane): number {
  const [aGeneral, aWaits, aBlocked, aLatest] = laneKey(a)
  const [bGeneral, bWaits, bBlocked, bLatest] = laneKey(b)
  return (
    aGeneral - bGeneral ||
    aWaits - bWaits ||
    aBlocked - bBlocked ||
    bLatest.localeCompare(aLatest) ||
    (a.repo ?? '').localeCompare(b.repo ?? '')
  )
}

export function toLanes(placed: readonly Placed[]): Lane[] {
  const lanes = new Map<string | null, ProjectCard[]>()
  for (const { repo, card } of placed) lanes.set(repo, [...(lanes.get(repo) ?? []), card])
  return [...lanes]
    .map(([repo, cards]) => ({ repo, cards: cards.sort(byStatusThenNewest) }))
    .sort(compareLanes)
}
