import type { SourceState } from '../shared/projects'
import { sourceProblem } from './projectLabels'

const SOURCE_NAMES = {
  tasks: 'TASKS.md',
  waiting: 'WAITING.json',
  tickets: 'tickets.json',
  waitingStore: 'waiting-items.json',
  github: 'GitHub',
} as const

type OkSource = Extract<SourceState, { state: 'ok' }>

function readTime(source: OkSource, clock: (ms: number) => string): string {
  return source.source === 'github'
    ? `${SOURCE_NAMES.github} read ${clock(source.checkedAt)}`
    : `${SOURCE_NAMES[source.source]} changed ${clock(source.changedAt)}`
}

export function readTimes(sources: readonly SourceState[], clock: (ms: number) => string): string {
  return sources
    .flatMap((source) => (source.state === 'ok' ? [readTime(source, clock)] : []))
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
