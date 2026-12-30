import { RANGES, type TimelineFilters } from './timelineFilters'
import { RANGE_LABELS } from './timelineLabels'

interface FilterControlsProps {
  repos: readonly string[]
  filters: TimelineFilters
  onFilters: (next: TimelineFilters) => void
}

export function FilterControls({ repos, filters, onFilters }: FilterControlsProps) {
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
          {repos.map((repo) => (
            <option key={repo} value={repo}>
              {repo}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
