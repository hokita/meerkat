import { join } from 'node:path'
import type { ProjectsView, SourceName, SourceState } from '../../shared/projects.js'
import type { BoardView } from '../../shared/types.js'
import { buildProjects } from './build.js'
import { createFileSource, type FileReading } from './file-source.js'
import { parseTasks } from './tasks.js'
import { parseWaiting } from './waiting.js'

export interface ProjectsService {
  refresh(): Promise<void>
  view(): ProjectsView
}

interface ProjectsServiceOptions {
  orchDir: string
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
  board,
  now,
}: ProjectsServiceOptions): ProjectsService {
  const tasks = createFileSource({
    path: join(orchDir, 'TASKS.md'),
    parse: (text) => ({ ok: true, value: parseTasks(text) }),
    now,
  })
  const waiting = createFileSource({
    path: join(orchDir, 'WAITING.json'),
    parse: parseWaiting,
    now,
  })

  return {
    async refresh() {
      await Promise.all([tasks.refresh(), waiting.refresh()])
    },
    view() {
      const { waiting: items, idle, done, working } = board()
      const built = buildProjects({
        tasks: valueOf(tasks.current(), []),
        waiting: valueOf(waiting.current(), []),
        sessions: [...items, ...working, ...done, ...idle],
      })
      return {
        ...built,
        sources: [sourceState('tasks', tasks.current()), sourceState('waiting', waiting.current())],
      }
    },
  }
}
