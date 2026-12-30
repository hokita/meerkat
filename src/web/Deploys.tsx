import { useState } from 'react'
import type { DeployEntry, DeploysView } from '../shared/deploys'
import {
  commitTime,
  deployName,
  deploysHeading,
  gapNote,
  moreCommitsLabel,
  noDeploysText,
  resultLabel,
} from './deployLabels'
import { useNow } from './elapsed'
import { FilterControls } from './FilterControls'
import { readTimes, SourceBanners } from './SourceBanners'
import { binsFor } from './timelineBins'
import { useTimelineFilters, type TimelineFilters } from './timelineFilters'
import { clockTime, dayName } from './timelineLabels'
import { useDeploys, type DeploysState } from './useDeploys'
import { isReadingGithub } from './useTimeline'

const MINUTE_MS = 60_000
const FOLDED_COMMITS = 5
const SHORT_SHA = 7

interface Day {
  name: string
  deploys: DeployEntry[]
}

function DeployItem({ deploy }: { deploy: DeployEntry }) {
  const [open, setOpen] = useState(false)
  const hidden = deploy.commits.length - FOLDED_COMMITS
  const shown = open ? deploy.commits : deploy.commits.slice(0, FOLDED_COMMITS)
  const note = gapNote(deploy)
  return (
    <article className="deploy" aria-label={deployName(deploy)}>
      <p className="deploy-head">
        <time dateTime={deploy.at}>{clockTime(deploy.at)}</time>
        <span className="deploy-repo">{deploy.repo}</span>
        <span>{deploy.target}</span>
        <span className={`deploy-result deploy-result-${deploy.result}`}>
          {resultLabel(deploy.result)}
        </span>
        <a className="deploy-run" href={deploy.url}>
          Run
        </a>
      </p>
      {shown.length > 0 && (
        <ul className="deploy-commits">
          {shown.map((commit) => (
            <li key={commit.sha}>
              <a className="deploy-sha" href={commit.url}>
                {commit.sha.slice(0, SHORT_SHA)}
              </a>
              <span className="deploy-subject">{commit.subject}</span>
              <time className="deploy-commit-time" dateTime={commit.at}>
                {commitTime(commit.at, deploy.at)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button
          type="button"
          className="deploy-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {moreCommitsLabel(hidden, open)}
        </button>
      )}
      {note !== null && <p className="deploy-note">{note}</p>}
    </article>
  )
}

function byDay(deploys: readonly DeployEntry[]): Day[] {
  const days = new Map<string, Day>()
  for (const deploy of deploys) {
    const name = dayName(Date.parse(deploy.at))
    const day = days.get(name) ?? { name, deploys: [] }
    day.deploys.push(deploy)
    days.set(name, day)
  }
  return [...days.values()]
}

function reposOf(deploys: readonly DeployEntry[], chosen: string | null): string[] {
  const repos = new Set(deploys.map((deploy) => deploy.repo))
  if (chosen !== null) repos.add(chosen)
  return [...repos]
}

interface ContentProps {
  view: DeploysView
  filters: TimelineFilters
  onFilters: (next: TimelineFilters) => void
  now: number
  clock: (ms: number) => string
}

function DeploysContent({ view, filters, onFilters, now, clock }: ContentProps) {
  const [first] = binsFor(filters.range, now)
  const start = first?.start ?? now
  const shown = view.deploys.filter(
    (deploy) =>
      Date.parse(deploy.at) >= start && (filters.repo === null || deploy.repo === filters.repo)
  )
  const failed = shown.filter((deploy) => deploy.result === 'failed').length
  return (
    <>
      <FilterControls
        repos={reposOf(view.deploys, filters.repo)}
        filters={filters}
        onFilters={onFilters}
      />
      {isReadingGithub(view) && (
        <p className="projects-loading" role="status">
          Reading deploys from GitHub
        </p>
      )}
      <h2 className="timeline-summary">{deploysHeading(shown.length, failed, filters.range)}</h2>
      {shown.length === 0 ? (
        <p className="empty">{noDeploysText(filters.range, filters.repo)}</p>
      ) : (
        byDay(shown).map((day) => (
          <section key={day.name} className="deploy-day" aria-label={day.name}>
            <h3>{day.name}</h3>
            {day.deploys.map((deploy) => (
              <DeployItem key={deploy.id} deploy={deploy} />
            ))}
          </section>
        ))
      )}
      <footer className="projects-footer">
        <p>{readTimes(view.sources, clock)}</p>
      </footer>
    </>
  )
}

interface DeploysBoardProps {
  deploys: DeploysState
  filters: TimelineFilters
  onFilters: (next: TimelineFilters) => void
  now: number
  clock: (ms: number) => string
}

export function DeploysBoard({ deploys, filters, onFilters, now, clock }: DeploysBoardProps) {
  if (deploys.state === 'loading') {
    return (
      <p className="projects-loading" role="status">
        Loading deploys
      </p>
    )
  }
  const { view } = deploys
  return (
    <main className="projects deploys">
      <SourceBanners lost={deploys.state === 'lost'} sources={view?.sources ?? []} clock={clock} />
      {view !== null && (
        <DeploysContent
          view={view}
          filters={filters}
          onFilters={onFilters}
          now={now}
          clock={clock}
        />
      )}
    </main>
  )
}

export function DeploysTab({ clock }: { clock: (ms: number) => string }) {
  const deploys = useDeploys()
  const { filters, setFilters } = useTimelineFilters()
  const now = useNow(MINUTE_MS)
  return (
    <DeploysBoard
      deploys={deploys}
      filters={filters}
      onFilters={setFilters}
      now={now}
      clock={clock}
    />
  )
}
