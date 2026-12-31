import { join } from 'node:path'
import type { DeploysView } from '../../shared/deploys.js'
import type { FileSourceName, ProjectsView, SourceState } from '../../shared/projects.js'
import type { TimelineView } from '../../shared/timeline.js'
import type { Card } from '../../shared/types.js'
import type { SupervisorState } from '../supervisor.js'
import type { TicketStore } from '../tickets/store.js'
import type { WaitingStore } from '../waiting/store.js'
import { buildDeploys } from '../deploys/build.js'
import { buildProjects } from './build.js'
import { createFileSource, type FileReading } from './file-source.js'
import type { GithubSource } from './github-source.js'
import type { LocalWork } from './local-work.js'
import { parseTasks } from './tasks.js'
import { buildTimeline } from '../timeline/build.js'
import type { TimelineSource } from '../timeline/source.js'
import { parseWaiting } from './waiting.js'
import { createRepoResolver } from './worktree.js'

export interface ProjectsService {
  refresh(): Promise<void>
  view(): ProjectsView
  watchedRepos(): ReadonlySet<string>
  timeline(): TimelineView
  deploys(): DeploysView
}

interface ProjectsServiceOptions {
  orchDir: string
  reposRoot: string
  projects: readonly string[]
  herdr: () => SupervisorState
  github: Pick<GithubSource, 'current'>
  timeline: Pick<TimelineSource, 'current'>
  tickets: Pick<TicketStore, 'current' | 'reloadIfInvalid'>
  waiting: Pick<WaitingStore, 'current' | 'reloadIfInvalid'>
  local: LocalWork
  now: () => number
}

function sourceState<T>(source: FileSourceName, reading: FileReading<T>): SourceState {
  if (reading.state === 'ok') return { source, state: 'ok', changedAt: reading.changedAt }
  if (reading.state === 'missing') return { source, state: 'missing', path: reading.path }
  return { source, state: 'invalid', error: reading.error }
}

type GithubLikeReading =
  | { state: 'loading' }
  | { state: 'ok'; checkedAt: number }
  | { state: 'unreachable'; error: string; checkedAt: number | null }

function githubState(reading: GithubLikeReading): SourceState {
  if (reading.state === 'loading') return { source: 'github', state: 'loading' }
  if (reading.state === 'ok') return { source: 'github', state: 'ok', checkedAt: reading.checkedAt }
  return {
    source: 'github',
    state: 'unreachable',
    error: reading.error,
    checkedAt: reading.checkedAt,
  }
}

type StoreReading = { state: 'ok'; changedAt: number } | { state: 'invalid'; error: string }

function storeState(source: FileSourceName, reading: StoreReading): SourceState {
  return reading.state === 'ok'
    ? { source, state: 'ok', changedAt: reading.changedAt }
    : { source, state: 'invalid', error: reading.error }
}

function valueOf<T>(reading: FileReading<T>, fallback: T): T {
  if (reading.state === 'missing') return fallback
  return reading.value ?? fallback
}

export function createProjectsService({
  orchDir,
  reposRoot,
  projects,
  herdr,
  github,
  timeline,
  tickets,
  waiting,
  local,
  now,
}: ProjectsServiceOptions): ProjectsService {
  const tasks = createFileSource({
    path: join(orchDir, 'TASKS.md'),
    parse: parseTasks,
  })
  const waitingFile = createFileSource({
    path: join(orchDir, 'WAITING.json'),
    parse: parseWaiting,
  })

  const repos = createRepoResolver({ root: reposRoot })
  const sessions = (): Card[] => {
    const { waiting: asking, working, done, idle } = herdr().board
    return [...asking, ...working, ...done, ...idle]
  }

  function build() {
    const snapshot = github.current()
    const { workers } = herdr()
    return buildProjects({
      tasks: valueOf(tasks.current(), []),
      waiting: waiting.current().items,
      waitingFile: valueOf(waitingFile.current(), []),
      sessions: sessions().map((session) => ({ ...session, repo: repos.repoOf(session.repo) })),
      workers: new Map(workers.map((worker) => [worker.address, worker])),
      local: (address) => local.current(address),
      events: timeline.current().events,
      github: snapshot.state === 'loading' ? null : snapshot.value,
      tickets: tickets.current().tickets,
      projects,
      now: now(),
    })
  }

  return {
    async refresh() {
      const folders = sessions().map((session) => session.repo)
      await Promise.all([
        tasks.refresh(),
        waitingFile.refresh(),
        repos.refresh(folders),
        local.refresh(herdr().workers),
        tickets.reloadIfInvalid(),
        waiting.reloadIfInvalid(),
      ])
    },
    view() {
      const snapshot = github.current()
      const built = build()
      return {
        waiting: built.waiting,
        cards: built.cards,
        herdr: herdr().herdr,
        sources: [
          sourceState('tasks', tasks.current()),
          sourceState('waiting', waitingFile.current()),
          storeState('tickets', tickets.current()),
          githubState(snapshot),
          storeState('waitingStore', waiting.current()),
        ],
      }
    },
    watchedRepos() {
      return new Set(build().watched)
    },
    timeline() {
      const reading = timeline.current()
      return {
        ...buildTimeline({
          tasks: valueOf(tasks.current(), []),
          events: reading.events,
          now: now(),
        }),
        sources: [sourceState('tasks', tasks.current()), githubState(reading)],
      }
    },
    deploys() {
      const reading = timeline.current()
      return { deploys: buildDeploys(reading.events), sources: [githubState(reading)] }
    },
  }
}
