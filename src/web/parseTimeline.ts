import { isRecord } from '../shared/guards'
import {
  DEPLOY_RESULTS,
  LANDING_KINDS,
  type Deploy,
  type Landing,
  type TaskMark,
  type TimelineLane,
  type TimelineView,
} from '../shared/timeline'
import { isListOf, isNullableText, isSource, isText } from './parseShared'

function isLanding(value: unknown): value is Landing {
  return (
    isRecord(value) &&
    ['id', 'at', 'sha', 'url'].every((key) => isText(value[key])) &&
    LANDING_KINDS.some((kind) => kind === value.kind)
  )
}

function isDeploy(value: unknown): value is Deploy {
  return (
    isRecord(value) &&
    ['id', 'at', 'workflow', 'url', 'sha'].every((key) => isText(value[key])) &&
    DEPLOY_RESULTS.some((result) => result === value.result)
  )
}

function isTaskMark(value: unknown): value is TaskMark {
  return (
    isRecord(value) &&
    ['date', 'title', 'status'].every((key) => isText(value[key])) &&
    typeof value.open === 'boolean'
  )
}

function isLane(value: unknown): value is TimelineLane {
  return (
    isRecord(value) &&
    isNullableText(value.repo) &&
    isListOf(value.landings, isLanding) &&
    isListOf(value.deploys, isDeploy) &&
    isListOf(value.tasks, isTaskMark)
  )
}

export function parseTimeline(body: unknown): TimelineView | null {
  if (!isRecord(body)) return null
  const { since, lanes, sources } = body
  if (!isText(since) || !isListOf(lanes, isLane) || !isListOf(sources, isSource)) return null
  return { since, lanes, sources }
}
