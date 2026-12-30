import { Fragment, useState } from 'react'
import type { TimelineLane, TimelineView } from '../shared/timeline'
import { useNow } from './elapsed'
import { readTimes, SourceBanners } from './SourceBanners'
import { binsFor, eventsIn, laneBins, type Bin, type LaneBins } from './timelineBins'
import { TimelineDetail } from './TimelineDetail'
import { RANGES, useTimelineFilters, type Range, type TimelineFilters } from './timelineFilters'
import { axisLabel, emptyText, RANGE_LABELS, summaryHeading } from './timelineLabels'
import { columnsFor, TimelineLaneView } from './TimelineLaneView'
import { isReadingGithub, useTimeline, type TimelineState } from './useTimeline'

const MINUTE_MS = 60_000

interface Shown {
  lane: TimelineLane
  name: string
  counted: LaneBins
}

interface Picked {
  range: Range
  name: string
  index: number
}

const sum = (values: readonly number[]): number => values.reduce((total, n) => total + n, 0)

function laneName(lane: TimelineLane): string {
  return lane.repo ?? 'General'
}

function isBusy(counted: LaneBins, index: number): boolean {
  return (
    (counted.landings[index] ?? 0) > 0 ||
    (counted.deploys[index] ?? 'none') !== 'none' ||
    (counted.finished[index] ?? 0) > 0
  )
}

function hasAnything(counted: LaneBins): boolean {
  return counted.landings.some((_, index) => isBusy(counted, index)) || counted.spans.length > 0
}

function selectionOf(picked: Picked | null, shown: readonly Shown[], range: Range): Picked | null {
  if (picked === null || picked.range !== range) return null
  return shown.some((lane) => lane.name === picked.name) ? picked : null
}

interface ContentProps {
  view: TimelineView
  filters: TimelineFilters
  onFilters: (next: TimelineFilters) => void
  now: number
  clock: (ms: number) => string
}

function Controls({ view, filters, onFilters }: Omit<ContentProps, 'now' | 'clock'>) {
  return (
    <div className="timeline-controls">
      <div className="segmented" role="group" aria-label="Range">
        {RANGES.map((range) => (
          <button
            key={range}
            type="button"
            aria-pressed={range === filters.range}
            onClick={() => onFilters({ ...filters, range })}
          >
            {RANGE_LABELS[range]}
          </button>
        ))}
      </div>
      <label className="timeline-repo">
        <span className="visually-hidden">Repo</span>
        <select
          value={filters.repo ?? ''}
          onChange={(event) => onFilters({ ...filters, repo: event.target.value || null })}
        >
          <option value="">All repos</option>
          {view.lanes.map((lane) => (
            <option key={laneName(lane)} value={laneName(lane)}>
              {laneName(lane)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function Axis({ bins, range }: { bins: readonly Bin[]; range: Range }) {
  return (
    <div className="timeline-axis" aria-hidden="true">
      <span />
      <div className="timeline-ticks" style={columnsFor(bins.length)}>
        {bins.map((bin, index) => (
          <span key={bin.start}>{axisLabel(bin, index, range)}</span>
        ))}
      </div>
    </div>
  )
}

function Legend() {
  return (
    <p className="timeline-legend">
      <span>
        <i className="timeline-key-landing" />
        landings
      </span>
      <span>
        <i className="timeline-deploy deploy-success" />
        deploys
      </span>
      <span>
        <i className="timeline-deploy deploy-failed" />a deploy failed
      </span>
      <span>
        <i className="timeline-key-span" />
        open task
      </span>
      <span>number: tasks finished that day</span>
    </p>
  )
}

function TimelineContent({ view, filters, onFilters, now, clock }: ContentProps) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const bins = binsFor(filters.range, now)
  const shown = view.lanes
    .filter((lane) => filters.repo === null || laneName(lane) === filters.repo)
    .map((lane) => ({ lane, name: laneName(lane), counted: laneBins(lane, bins, now) }))
    .filter(({ counted }) => hasAnything(counted))
  const selection = selectionOf(picked, shown, filters.range)
  const selectedBin = selection === null ? undefined : bins[selection.index]
  const maxLandings = Math.max(1, ...shown.flatMap(({ counted }) => counted.landings))

  return (
    <>
      <Controls view={view} filters={filters} onFilters={onFilters} />
      {isReadingGithub(view) && (
        <p className="projects-loading" role="status">
          Reading landings and deploys from GitHub
        </p>
      )}
      <h2 className="timeline-summary">
        {summaryHeading(
          sum(shown.map(({ counted }) => sum(counted.landings))),
          sum(shown.map(({ counted }) => sum(counted.deployCounts))),
          sum(shown.map(({ counted }) => counted.failedDeploys)),
          filters.range
        )}
      </h2>
      {shown.length === 0 ? (
        <p className="empty">{emptyText(filters.range)}</p>
      ) : (
        <div className="timeline-lanes">
          <Axis bins={bins} range={filters.range} />
          {shown.map(({ lane, name, counted }) => (
            <Fragment key={name}>
              <TimelineLaneView
                name={name}
                bins={bins}
                counted={counted}
                selected={selection?.name === name ? selection.index : null}
                maxLandings={maxLandings}
                onSelect={(index) => setPicked({ range: filters.range, name, index })}
                onToggle={(index) =>
                  setPicked(
                    selection?.name === name && selection.index === index
                      ? null
                      : { range: filters.range, name, index }
                  )
                }
              />
              {selection?.name === name && selectedBin !== undefined && (
                <TimelineDetail
                  key={`${name}:${selectedBin.start}`}
                  name={name}
                  bin={selectedBin}
                  events={eventsIn(lane, selectedBin)}
                />
              )}
            </Fragment>
          ))}
          <Legend />
        </div>
      )}
      <footer className="projects-footer">
        <p>{readTimes(view.sources, clock)}</p>
      </footer>
    </>
  )
}

interface TimelineBoardProps {
  timeline: TimelineState
  filters: TimelineFilters
  onFilters: (next: TimelineFilters) => void
  now: number
  clock: (ms: number) => string
}

export function TimelineBoard({ timeline, filters, onFilters, now, clock }: TimelineBoardProps) {
  if (timeline.state === 'loading') {
    return (
      <p className="projects-loading" role="status">
        Loading timeline
      </p>
    )
  }
  const { view } = timeline
  return (
    <main className="projects timeline">
      <SourceBanners lost={timeline.state === 'lost'} sources={view?.sources ?? []} clock={clock} />
      {view !== null && (
        <TimelineContent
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

export function TimelineTab({ clock }: { clock: (ms: number) => string }) {
  const timeline = useTimeline()
  const { filters, setFilters } = useTimelineFilters()
  const now = useNow(MINUTE_MS)
  return (
    <TimelineBoard
      timeline={timeline}
      filters={filters}
      onFilters={setFilters}
      now={now}
      clock={clock}
    />
  )
}
