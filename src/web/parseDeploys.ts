import {
  DEPLOY_GAPS,
  type DeployEntry,
  type DeploysView,
  type ShippedCommit,
} from '../shared/deploys'
import { isRecord } from '../shared/guards'
import { DEPLOY_RESULTS } from '../shared/timeline'
import { isListOf, isSource, isText } from './parseShared'

function isShippedCommit(value: unknown): value is ShippedCommit {
  return isRecord(value) && ['sha', 'subject', 'at', 'url'].every((key) => isText(value[key]))
}

function isDeployEntry(value: unknown): value is DeployEntry {
  return (
    isRecord(value) &&
    ['id', 'repo', 'target', 'at', 'url'].every((key) => isText(value[key])) &&
    DEPLOY_RESULTS.some((result) => result === value.result) &&
    DEPLOY_GAPS.some((gap) => gap === value.gap) &&
    isListOf(value.commits, isShippedCommit)
  )
}

export function parseDeploys(body: unknown): DeploysView | null {
  if (!isRecord(body)) return null
  const { deploys, sources } = body
  if (!isListOf(deploys, isDeployEntry) || !isListOf(sources, isSource)) return null
  return { deploys, sources }
}
