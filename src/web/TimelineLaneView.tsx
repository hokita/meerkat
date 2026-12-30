import { useRef, type KeyboardEvent } from 'react'
import type { Bin, LaneBins } from './timelineBins'
import { cellLabel, taskStatusLabel } from './timelineLabels'

interface TimelineLaneViewProps {
  name: string
  bins: readonly Bin[]
  counted: LaneBins
  selected: number | null
  maxLandings: number
  onSelect: (index: number) => void
  onToggle: (index: number) => void
}

const BAR_MAX_PX = 28
const BAR_MIN_PX = 3

export function columnsFor(count: number): { gridTemplateColumns: string } {
  return { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }
}

function barHeight(count: number, max: number): number {
  if (count === 0) return 0
  return Math.max(BAR_MIN_PX, Math.round(BAR_MAX_PX * Math.sqrt(count / max)))
}

function keyTarget(key: string, index: number, last: number): number | null {
  if (key === 'ArrowLeft') return Math.max(0, index - 1)
  if (key === 'ArrowRight') return Math.min(last, index + 1)
  if (key === 'Home') return 0
  if (key === 'End') return last
  return null
}

export function TimelineLaneView({
  name,
  bins,
  counted,
  selected,
  maxLandings,
  onSelect,
  onToggle,
}: TimelineLaneViewProps) {
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const tabStop = selected ?? bins.length - 1
  const columns = columnsFor(bins.length)
  const daily = bins.every((bin) => bin.hour === null)

  function onKeyDown(event: KeyboardEvent, index: number): void {
    const next = keyTarget(event.key, index, bins.length - 1)
    if (next === null) return
    event.preventDefault()
    onSelect(next)
    cells.current[next]?.focus()
  }

  const headingId = `timeline-lane-${name}`
  return (
    <div className="timeline-lane" role="group" aria-labelledby={headingId}>
      <h3 id={headingId}>{name}</h3>
      <div className="timeline-strip">
        <div className="timeline-cells" style={columns}>
          {bins.map((bin, index) => (
            <button
              key={bin.start}
              ref={(cell) => {
                cells.current[index] = cell
              }}
              type="button"
              className="timeline-cell"
              aria-pressed={selected === index}
              aria-label={cellLabel(name, bin, {
                landings: counted.landings[index] ?? 0,
                deploys: counted.deployCounts[index] ?? 0,
                mark: counted.deploys[index] ?? 'none',
                finished: counted.finished[index] ?? 0,
              })}
              tabIndex={index === tabStop ? 0 : -1}
              onClick={() => onToggle(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span
                className="timeline-landings"
                style={{ height: `${barHeight(counted.landings[index] ?? 0, maxLandings)}px` }}
              />
              <span className={`timeline-deploy deploy-${counted.deploys[index] ?? 'none'}`} />
            </button>
          ))}
        </div>
        {counted.spans.length > 0 && (
          <div className="timeline-spans" style={columns} aria-hidden="true">
            {counted.spans.map(({ task, from, to }) => (
              <span
                key={`${task.date}:${task.title}`}
                className="timeline-span"
                style={{ gridColumn: `${from + 1} / ${to + 2}` }}
              >
                {taskStatusLabel(task.status)}: {task.title}
              </span>
            ))}
          </div>
        )}
        {daily && counted.finished.some((n) => n > 0) && (
          <div className="timeline-finished" style={columns} aria-hidden="true">
            {counted.finished.map((n, index) => (
              <span key={bins[index]?.start ?? index}>{n > 0 ? n : ''}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
