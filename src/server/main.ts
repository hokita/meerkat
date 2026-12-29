import { realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createToken } from './guard.js'
import { createHcClient } from './hc/client.js'
import { createReplySender } from './hc/reply-sender.js'
import { createHttpServer, listen } from './http.js'
import { createGithubSource, runGhGraphql } from './projects/github-source.js'
import { createProjectsService } from './projects/service.js'
import { createSupervisor } from './supervisor.js'

export interface MeerkatConfig {
  port: number
  socketPath: string
  orchDir: string
  ghCommand: string
  staticDir: string
}

const DEFAULT_PORT = 4321
const PROJECTS_REFRESH_MS = 5000
const GITHUB_REFRESH_MS = 60_000
const PLAIN_PORT = /^[1-9][0-9]{0,4}$/

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT
  const port = PLAIN_PORT.test(value) ? Number(value) : 0
  if (port < 1 || port > 65535) throw new Error(`Invalid MEERKAT_PORT: ${value}`)
  return port
}

export function readConfig(env: NodeJS.ProcessEnv, home: string): MeerkatConfig {
  return {
    port: parsePort(env.MEERKAT_PORT),
    socketPath:
      env.MEERKAT_HC_SOCKET ??
      path.join(home, '.local', 'state', 'herdr-core', 'default', 'default.sock'),
    orchDir: env.MEERKAT_ORCH_DIR ?? path.join(home, 'ghq', 'github.com', 'hokita', 'orch'),
    ghCommand: env.MEERKAT_GH_COMMAND ?? 'gh',
    staticDir: fileURLToPath(new URL('../web', import.meta.url)),
  }
}

export async function run(env: NodeJS.ProcessEnv, home: string): Promise<void> {
  const config = readConfig(env, home)
  const client = createHcClient({ socketPath: config.socketPath })
  const supervisor = createSupervisor({ client, home })
  const github = createGithubSource({ fetch: () => runGhGraphql(config.ghCommand), now: Date.now })
  const projects = createProjectsService({
    orchDir: config.orchDir,
    reposRoot: path.dirname(config.orchDir),
    board: () => supervisor.current().board,
    github,
    now: Date.now,
  })
  const server = createHttpServer({
    supervisor,
    client,
    sender: createReplySender({ socketPath: config.socketPath }),
    projects,
    port: config.port,
    token: createToken(),
    staticDir: config.staticDir,
  })

  supervisor.start()
  await projects.refresh()
  const projectsTimer = setInterval(() => void projects.refresh(), PROJECTS_REFRESH_MS)
  void github.refresh()
  const githubTimer = setInterval(() => void github.refresh(), GITHUB_REFRESH_MS)
  try {
    await listen(server, config.port)
  } catch (error) {
    clearInterval(projectsTimer)
    clearInterval(githubTimer)
    await supervisor.stop()
    throw error
  }
  console.log(`Meerkat on http://localhost:${config.port}`)

  const shutdown = async (): Promise<void> => {
    clearInterval(projectsTimer)
    clearInterval(githubTimer)
    await supervisor.stop()
    server.close(() => process.exit(0))
    server.closeAllConnections()
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())
}

function isEntryModule(): boolean {
  const entry = process.argv[1]
  if (entry === undefined) return false
  return import.meta.url === pathToFileURL(realpathSync(entry)).href
}

if (isEntryModule()) {
  run(process.env, os.homedir()).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
