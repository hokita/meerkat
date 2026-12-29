import { join } from 'node:path'
import type { ProjectsView, SourceName, SourceState } from '../../shared/projects.js'
import type { BoardView, Card } from '../../shared/types.js'
import { buildProjects } from './build.js'
import { createFileSource, type FileReading } from './file-source.js'
import { parseTasks } from './tasks.js'
import { parseWaiting } from './waiting.js'
import { createRepoResolver } from './worktree.js'

export interface ProjectsService {
  refresh(): Promise<void>
  view(): ProjectsView
}

interface ProjectsServiceOptions {
  orchDir: string
  reposRoot: string
  board: () => BoardView
  now: () => number
}

function sourceState<T>(source: SourceName, reading: FileReading<T>): SourceState {
  if (reading.state === 'ok') return { source, state: 'ok', checkedAt: reading.checkedAt }
  if (reading.state === 'missing') return { source, state: 'missing', path: reading.path }
  return { source, state: 'invalid', error: reading.error }
}

function valueOf<T>(reading: FileReading<T>, fallback: T): T {
  if (reading.state === 'missing') return fallback
  return reading.value ?? fallback
}

export function createProjectsService({
  orchDir,
  reposRoot,
  board,
  now,
}: ProjectsServiceOptions): ProjectsService {
  const tasks = createFileSource({
    path: join(orchDir, 'TASKS.md'),
    parse: parseTasks,
    now,
  })
  const waiting = createFileSource({
    path: join(orchDir, 'WAITING.json'),
    parse: parseWaiting,
    now,
  })

  const repos = createRepoResolver({ root: reposRoot })
  const sessions = (): Card[] => {
    const { waiting: asking, working, done, idle } = board()
    return [...asking, ...working, ...done, ...idle]
  }

  return {
    async refresh() {
      const folders = sessions().map((session) => session.repo)
      await Promise.all([tasks.refresh(), waiting.refresh(), repos.refresh(folders)])
    },
    view() {
      const built = buildProjects({
        tasks: valueOf(tasks.current(), []),
        waiting: valueOf(waiting.current(), []),
        sessions: sessions().map((session) => ({ ...session, repo: repos.repoOf(session.repo) })),
      })
      return {
        ...built,
        sources: [sourceState('tasks', tasks.current()), sourceState('waiting', waiting.current())],
      }
    },
  }
}
