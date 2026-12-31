import { watch, type FSWatcher } from 'node:fs'

function tryWatch(dir: string, onChange: () => void): FSWatcher | null {
  try {
    return watch(dir, onChange)
  } catch {
    return null
  }
}

export function watchFolder(dir: string, onChange: () => void): () => void {
  const watcher = tryWatch(dir, onChange)
  if (watcher === null) return () => undefined
  watcher.on('error', () => watcher.close())
  return () => watcher.close()
}
