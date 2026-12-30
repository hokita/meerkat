import type { DeploysView } from '../shared/deploys'
import { parseDeploys } from './parseDeploys'
import { usePolled, type FetchJson, type Polled } from './usePolled'
import { githubPollInterval } from './useTimeline'

export type DeploysState = Polled<DeploysView>

export function useDeploys(fetchDeploys: FetchJson = fetch): DeploysState {
  return usePolled('/api/deploys', parseDeploys, githubPollInterval, fetchDeploys)
}
