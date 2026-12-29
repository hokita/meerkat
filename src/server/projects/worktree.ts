import { execFile } from 'node:child_process'
import { basename, dirname, join } from 'node:path'

const GIT_TIMEOUT_MS = 5000
const PLAIN_FOLDER = /^[\w][\w.-]*$/

export interface RepoResolver {
  refresh(folders: readonly string[]): Promise<void>
  repoOf(folder: string): string
}

function commonDir(folder: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      { timeout: GIT_TIMEOUT_MS },
      (error, stdout) => resolve(error === null ? stdout.trim() : null)
    )
  })
}

async function owningRepo(root: string, folder: string): Promise<string> {
  if (!PLAIN_FOLDER.test(folder)) return folder
  const common = await commonDir(join(root, folder))
  if (common === null || basename(common) !== '.git') return folder
  return basename(dirname(common))
}

export function createRepoResolver({ root }: { root: string }): RepoResolver {
  const owners = new Map<string, string>()
  return {
    async refresh(folders) {
      const unseen = [...new Set(folders)].filter((folder) => !owners.has(folder))
      const found = await Promise.all(unseen.map((folder) => owningRepo(root, folder)))
      unseen.forEach((folder, i) => owners.set(folder, found[i] ?? folder))
    },
    repoOf: (folder) => owners.get(folder) ?? folder,
  }
}
