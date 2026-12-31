import type { PullChip } from '../../shared/projects.js'
import type { GithubPull } from './github-parse.js'

const PULL_NUMBER = /\/pull\/(\d+)$/

export function pullChip(url: string, pull: GithubPull | undefined): PullChip {
  return {
    url,
    number: pull?.number ?? Number(PULL_NUMBER.exec(url)?.[1] ?? 0),
    state: pull?.state ?? null,
    draft: pull?.draft ?? false,
    codex: pull?.codex ?? null,
    ci: pull?.ci ?? null,
    deploy: pull?.deploy ?? null,
  }
}
