import type { ProjectCard } from '../../shared/projects.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { Commit } from '../timeline/github-history.js'
import { card } from './card.js'
import { ciPlacement, shaCi, WATCHED_CI, type Placement } from './stages.js'

export interface Landings {
  cards: ProjectCard[]
  watched: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const SHOWN_DAYS = 7
const CI_GRACE_MS = 15 * 60 * 1000
const PULL_SQUASH = /\(#\d+\)$/
const NO_RUN: Placement = { stage: 'done', pill: { text: 'no CI run', tone: 'plain' } }

function localDay(ms: number): string {
  const date = new Date(ms)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function byDay(commits: readonly Commit[], since: string): Map<string, Commit[]> {
  const days = new Map<string, Commit[]>()
  for (const commit of commits) {
    if (PULL_SQUASH.test(commit.subject)) continue
    const day = localDay(Date.parse(commit.at))
    if (day < since) continue
    days.set(day, [...(days.get(day) ?? []), commit])
  }
  return days
}

function newestOf(commits: readonly Commit[]): Commit | undefined {
  return commits.reduce<Commit | undefined>(
    (newest, commit) => (newest === undefined || commit.at > newest.at ? commit : newest),
    undefined
  )
}

function titleOf(newest: Commit, count: number): string {
  return count > 1 ? `main: ${newest.subject} (+${count - 1} more)` : `main: ${newest.subject}`
}

export function landingCards(events: ReadonlyMap<string, RepoEvents>, now: number): Landings {
  const since = localDay(now - SHOWN_DAYS * DAY_MS + DAY_MS)
  const cards: ProjectCard[] = []
  const watched = new Set<string>()
  for (const [repo, repoEvents] of events) {
    for (const [day, commits] of byDay(repoEvents.commits, since)) {
      const newest = newestOf(commits)
      if (newest === undefined) continue
      const ci = shaCi(repoEvents, newest.sha)
      const stale = ci === 'unseen' && now - Date.parse(newest.at) > CI_GRACE_MS
      if (WATCHED_CI.has(ci) && !stale) watched.add(repo)
      cards.push(
        card({
          id: `landing:${repo}:${day}`,
          title: titleOf(newest, commits.length),
          ...(stale ? NO_RUN : ciPlacement(ci)),
          repo,
          link: newest.url,
          date: day,
        })
      )
    }
  }
  return {
    cards: cards.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
    watched: [...watched],
  }
}
