import type { SourceState } from '../shared/projects'
import type { TimelineView } from '../shared/timeline'
import { parseTimeline } from './parseTimeline'
import { usePolled, type FetchJson, type Polled } from './usePolled'

export const TIMELINE_POLL_MS = 60_000
export const TIMELINE_WARMUP_MS = 5_000

export type TimelineState = Polled<TimelineView>

export function isReadingGithub(view: { sources: readonly SourceState[] }): boolean {
  return view.sources.some((source) => source.source === 'github' && source.state === 'loading')
}

export function githubPollInterval(view: { sources: readonly SourceState[] } | null): number {
  return view !== null && isReadingGithub(view) ? TIMELINE_WARMUP_MS : TIMELINE_POLL_MS
}

export function useTimeline(fetchTimeline: FetchJson = fetch): TimelineState {
  return usePolled('/api/timeline', parseTimeline, githubPollInterval, fetchTimeline)
}
