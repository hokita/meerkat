import type { SourceState } from '../shared/projects'
import { sourceProblem } from './projectLabels'

const SOURCE_NAMES = {
  tasks: 'TASKS.md',
  waiting: 'WAITING.json',
  tickets: 'tickets.json',
  github: 'GitHub',
} as const

export function readTimes(sources: readonly SourceState[], clock: (ms: number) => string): string {
  return sources
    .flatMap((source) =>
      source.state === 'ok'
        ? [`${SOURCE_NAMES[source.source]} read ${clock(source.checkedAt)}`]
        : []
    )
    .join(' · ')
}

interface SourceBannersProps {
  lost: boolean
  sources: readonly SourceState[]
  clock: (ms: number) => string
}

export function SourceBanners({ lost, sources, clock }: SourceBannersProps) {
  const problems = sources.flatMap((source) => sourceProblem(source, clock) ?? [])
  if (!lost && problems.length === 0) return null
  return (
    <div className="banners">
      {lost && (
        <p className="banner" role="status">
          Meerkat server not reachable — retrying
        </p>
      )}
      {problems.map((problem) => (
        <p key={problem} className="banner" role="status">
          {problem}
        </p>
      ))}
    </div>
  )
}
