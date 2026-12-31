import type { WorkerFacts } from '../supervisor.js'
import type { GitFacts } from './git-state.js'
import { activityUnder, type Activity, type Proc } from './processes.js'

export interface LocalFacts {
  git: GitFacts
  activity: Activity | null
  kept: boolean
}

export interface LocalWork {
  refresh(workers: readonly WorkerFacts[]): Promise<void>
  current(address: string): LocalFacts | null
}

interface LocalWorkOptions {
  readProcesses: () => Promise<Proc[]>
  readGit: (cwd: string) => Promise<GitFacts>
}

interface Remembered {
  head: string
  activity: Activity
}

function recall(memory: Remembered | undefined, git: GitFacts): Activity | null {
  if (memory === undefined || !git.clean || git.head !== memory.head) return null
  return memory.activity
}

export function createLocalWork({ readProcesses, readGit }: LocalWorkOptions): LocalWork {
  let facts = new Map<string, LocalFacts>()
  const memory = new Map<string, Remembered>()

  function settle(address: string, git: GitFacts, live: Activity | null): LocalFacts {
    if (live !== null) {
      if (git.head === null) memory.delete(address)
      else memory.set(address, { head: git.head, activity: live })
      return { git, activity: live, kept: false }
    }
    const kept = recall(memory.get(address), git)
    if (kept === null) memory.delete(address)
    return { git, activity: kept, kept: kept !== null }
  }

  return {
    async refresh(workers) {
      const procs = await readProcesses()
      const gits = await Promise.all(workers.map((worker) => readGit(worker.cwd)))
      const next = new Map<string, LocalFacts>()
      workers.forEach((worker, i) => {
        const git = gits[i] ?? { head: null, clean: false, pushed: null }
        const live = worker.pid === null ? null : activityUnder(procs, worker.pid)
        next.set(worker.address, settle(worker.address, git, live))
      })
      for (const address of memory.keys()) if (!next.has(address)) memory.delete(address)
      facts = next
    },
    current: (address) => facts.get(address) ?? null,
  }
}
