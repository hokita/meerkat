import { realpathSync } from 'node:fs'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { anyOf, createChanges } from './changes.js'
import { watchFolder } from './folder-watch.js'
import { createToken } from './guard.js'
import { createHcClient } from './hc/client.js'
import { createReplySender } from './hc/reply-sender.js'
import { createHttpServer, listen } from './http.js'
import { readGitFacts } from './projects/git-state.js'
import { createGithubSource, runGhGraphql } from './projects/github-source.js'
import { createLocalWork } from './projects/local-work.js'
import { readProcesses } from './projects/processes.js'
import { createProjectsService } from './projects/service.js'
import { createTicketStore } from './tickets/store.js'
import { createWaitingStore } from './waiting/store.js'
import { createGhEvents } from './timeline/github-events.js'
import { createTimelineSource, repoListing } from './timeline/source.js'
import { createSupervisor } from './supervisor.js'

export interface MeerkatConfig {
  port: number
  socketPath: string
  orchDir: string
  projects: string[]
  ghCommand: string
  tailnetHost: string | null
  tailnetName: string | null
  staticDir: string
  stateDir: string
}

const DEFAULT_PORT = 4321
const PROJECTS_REFRESH_MS = 2000
const GITHUB_REFRESH_MS = 60_000
const TIMELINE_REFRESH_MS = 15_000
const PRIVATE_DIR_MODE = 0o700
const PRIVATE_FILE_MODE = 0o600
const PLAIN_PORT = /^[1-9][0-9]{0,4}$/
const IPV4 = /^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$/
const TAILSCALE_FIRST_OCTET = 100
const TAILSCALE_SECOND_OCTETS = { from: 64, to: 127 }
const MAGIC_DNS_NAME = /^([a-z0-9](-*[a-z0-9])*\.)+ts\.net$/

const DEFAULT_PROJECTS = [
  'aoharu',
  'meerkat',
  'mouse2',
  'hamster',
  'corgi',
  'eagle',
  'owlet',
  'pigeon',
  'gecko',
  'unslop-shrimp',
]

function parseProjects(value: string | undefined): string[] {
  if (value === undefined) return DEFAULT_PROJECTS
  const projects = value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '')
  if (projects.length === 0) throw new Error('MEERKAT_PROJECTS names no project')
  return projects
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT
  const port = PLAIN_PORT.test(value) ? Number(value) : 0
  if (port < 1 || port > 65535) throw new Error(`Invalid MEERKAT_PORT: ${value}`)
  return port
}

function isTailscaleAddress(value: string): boolean {
  const octets = IPV4.exec(value)?.slice(1).map(Number)
  if (octets === undefined || octets.some((octet) => octet > 255)) return false
  const [first, second] = octets
  return (
    first === TAILSCALE_FIRST_OCTET &&
    second !== undefined &&
    second >= TAILSCALE_SECOND_OCTETS.from &&
    second <= TAILSCALE_SECOND_OCTETS.to
  )
}

function parseTailnetHost(value: string | undefined): string | null {
  if (value === undefined) return null
  if (!isTailscaleAddress(value)) {
    throw new Error(`MEERKAT_TAILNET_HOST must be a Tailscale address (100.64.0.0/10): ${value}`)
  }
  return value
}

function parseTailnetName(value: string | undefined, host: string | null): string | null {
  if (value === undefined) return null
  if (!MAGIC_DNS_NAME.test(value)) {
    throw new Error(`MEERKAT_TAILNET_NAME must be a Tailscale MagicDNS name (*.ts.net): ${value}`)
  }
  if (host === null) throw new Error('MEERKAT_TAILNET_NAME needs MEERKAT_TAILNET_HOST')
  return value
}

export function readConfig(env: NodeJS.ProcessEnv, home: string): MeerkatConfig {
  const tailnetHost = parseTailnetHost(env.MEERKAT_TAILNET_HOST)
  return {
    port: parsePort(env.MEERKAT_PORT),
    socketPath:
      env.MEERKAT_HC_SOCKET ??
      path.join(home, '.local', 'state', 'herdr-core', 'default', 'default.sock'),
    orchDir: env.MEERKAT_ORCH_DIR ?? path.join(home, 'ghq', 'github.com', 'hokita', 'orch'),
    projects: parseProjects(env.MEERKAT_PROJECTS),
    ghCommand: env.MEERKAT_GH_COMMAND ?? 'gh',
    tailnetHost,
    tailnetName: parseTailnetName(env.MEERKAT_TAILNET_NAME, tailnetHost),
    staticDir: fileURLToPath(new URL('../web', import.meta.url)),
    stateDir: env.MEERKAT_STATE_DIR ?? path.join(home, '.local', 'state', 'meerkat'),
  }
}

async function writeTokenFile(stateDir: string, token: string): Promise<void> {
  await mkdir(stateDir, { recursive: true, mode: PRIVATE_DIR_MODE })
  const file = path.join(stateDir, 'token')
  await writeFile(file, `${token}\n`, { mode: PRIVATE_FILE_MODE })
  await chmod(file, PRIVATE_FILE_MODE)
}

export async function run(env: NodeJS.ProcessEnv, home: string): Promise<void> {
  const config = readConfig(env, home)
  const client = createHcClient({ socketPath: config.socketPath })
  const supervisor = createSupervisor({ client, home })
  const github = createGithubSource({ fetch: () => runGhGraphql(config.ghCommand), now: Date.now })
  const timeline = createTimelineSource({
    repos: () => repoListing(github.current()),
    watched: () => projects.watchedRepos(),
    fetchEvents: createGhEvents(config.ghCommand),
    now: Date.now,
  })
  const tickets = createTicketStore({
    path: path.join(config.stateDir, 'tickets.json'),
    now: Date.now,
  })
  await tickets.load()
  const waiting = createWaitingStore({
    path: path.join(config.stateDir, 'waiting-items.json'),
    now: Date.now,
  })
  await waiting.load()
  const projects = createProjectsService({
    orchDir: config.orchDir,
    reposRoot: path.dirname(config.orchDir),
    projects: config.projects,
    herdr: () => supervisor.current(),
    github,
    timeline,
    tickets,
    waiting,
    local: createLocalWork({ readProcesses, readGit: readGitFacts }),
    now: Date.now,
  })
  const token = createToken()
  const changes = createChanges()
  const serverOptions = {
    supervisor,
    client,
    sender: createReplySender({ socketPath: config.socketPath }),
    projects,
    tickets,
    waiting,
    projectsChanged: anyOf(
      (listener) => supervisor.onChange(listener),
      tickets.onChange,
      waiting.onChange,
      changes.subscribe
    ),
    port: config.port,
    token,
    staticDir: config.staticDir,
  }
  const server = createHttpServer(serverOptions)
  const { tailnetHost } = config
  const tailnet =
    tailnetHost === null
      ? null
      : {
          host: tailnetHost,
          server: createHttpServer({
            ...serverOptions,
            remoteHost: tailnetHost,
            remoteName: config.tailnetName ?? undefined,
          }),
        }
  const servers = tailnet === null ? [server] : [server, tailnet.server]

  const thenNotify = (refresh: () => Promise<void>) => async (): Promise<void> => {
    await refresh()
    changes.notify()
  }
  const refreshProjects = thenNotify(() => projects.refresh())
  const refreshTimeline = thenNotify(() => timeline.refresh())
  const refreshGithub = thenNotify(async () => {
    await github.refresh()
    await timeline.refresh()
  })

  supervisor.start()
  await projects.refresh()
  const projectsTimer = setInterval(() => void refreshProjects(), PROJECTS_REFRESH_MS)
  const stopWatch = watchFolder(config.orchDir, () => void refreshProjects())
  void refreshGithub()
  const githubTimer = setInterval(() => void refreshGithub(), GITHUB_REFRESH_MS)
  const timelineTimer = setInterval(() => void refreshTimeline(), TIMELINE_REFRESH_MS)
  const stopTimers = (): void => {
    clearInterval(projectsTimer)
    clearInterval(githubTimer)
    clearInterval(timelineTimer)
    stopWatch()
  }
  try {
    await listen(server, config.port)
    if (tailnet !== null) await listen(tailnet.server, config.port, tailnet.host)
  } catch (error) {
    stopTimers()
    server.close()
    await supervisor.stop()
    throw error
  }
  await writeTokenFile(config.stateDir, token)
  console.log(`Meerkat on http://localhost:${config.port}`)
  if (tailnet !== null) console.log(`Read-only on http://${tailnet.host}:${config.port}`)

  const shutdown = async (): Promise<void> => {
    stopTimers()
    await supervisor.stop()
    let open = servers.length
    for (const each of servers) {
      each.close(() => {
        open -= 1
        if (open === 0) process.exit(0)
      })
      each.closeAllConnections()
    }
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
