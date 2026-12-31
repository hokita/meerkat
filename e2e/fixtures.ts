import { spawn, type ChildProcess } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect } from '@playwright/test'
import { READ_METHODS, REPLY_METHODS } from '../src/server/hc/allowlist.js'
import { startFakeHc, type FakeHc } from '../test-support/fake-hc.js'

export interface Meerkat {
  fake: FakeHc
  baseURL: string
  sessionsURL: string
  orchDir: string
  env: Record<string, string>
  cli: (args: string[]) => Promise<CliRun>
}

export interface CliRun {
  code: number | null
  stdout: string
  stderr: string
}

interface Fixtures {
  meerkat: Meerkat
}

interface Options {
  initialCore: { terminals: unknown[] }
  initialReads: Record<string, string>
  subscribeDelayMs: number
  orchFiles: Record<string, string>
  githubBody: string
  activityBody: string
  historyBody: string
}

interface GithubBodies {
  graphql: string
  activity: string
  history: string
}

const STARTUP_TIMEOUT_MS = 15_000
const KILL_AFTER_MS = 5_000
const MAIN_PATH = fileURLToPath(new URL('../dist/server/main.js', import.meta.url))
const CLI_PATH = fileURLToPath(new URL('../scripts/meerkat', import.meta.url))

const EMPTY_GITHUB = JSON.stringify({ data: { viewer: { repositories: { nodes: [] } } } })

function firstPage(pages: string): string {
  const parsed: unknown = JSON.parse(pages)
  if (!Array.isArray(parsed)) throw new Error('historyBody must be a list of pages')
  const list: unknown[] = parsed
  return JSON.stringify(list[0] ?? null)
}

async function fakeOrchestrator(files: Record<string, string>, github: GithubBodies) {
  const dir = await mkdtemp(join(tmpdir(), 'meerkat-e2e-orch-'))
  const orchDir = join(dir, 'orch')
  await mkdir(orchDir)
  for (const [name, text] of Object.entries(files)) await writeFile(join(orchDir, name), text)
  for (const [name, body] of Object.entries(github))
    await writeFile(join(dir, `${name}.json`), body)
  await writeFile(join(dir, 'newest.json'), firstPage(github.history))
  const gh = join(dir, 'gh')
  await writeFile(
    gh,
    [
      '#!/bin/sh',
      'case "$*" in',
      `  *graphql*--paginate*owner=*) cat '${join(dir, 'history.json')}' ;;`,
      `  *graphql*owner=*) cat '${join(dir, 'newest.json')}' ;;`,
      `  *graphql*) cat '${join(dir, 'graphql.json')}' ;;`,
      `  */activity*) cat '${join(dir, 'activity.json')}' ;;`,
      '  *) exit 1 ;;',
      'esac',
      '',
    ].join('\n')
  )
  await chmod(gh, 0o755)
  return { dir, orchDir, gh }
}

function readPort(): string {
  return process.env['MEERKAT_E2E_PORT'] ?? '43219'
}

function waitForStartup(child: ChildProcess, port: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => {
      reject(new Error(`Meerkat did not start within ${STARTUP_TIMEOUT_MS} ms: ${output}`))
    }, STARTUP_TIMEOUT_MS)
    const onData = (chunk: Buffer): void => {
      output += chunk.toString()
      if (output.includes(`Meerkat on http://localhost:${port}`)) {
        clearTimeout(timer)
        resolve()
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(
        new Error(`Meerkat exited with code ${String(code)} before starting: ${output.trim()}`)
      )
    })
  })
}

function runCli(args: string[], env: NodeJS.ProcessEnv): Promise<CliRun> {
  return new Promise<CliRun>((resolve, reject) => {
    const child = spawn(CLI_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'], env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.once('error', reject)
    child.once('exit', (code) => resolve({ code, stdout, stderr }))
  })
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS)
  await exited
  clearTimeout(timer)
}

export const test = base.extend<Fixtures & Options>({
  initialCore: [{ terminals: [] }, { option: true }],
  initialReads: [{}, { option: true }],
  subscribeDelayMs: [0, { option: true }],
  orchFiles: [{}, { option: true }],
  githubBody: [EMPTY_GITHUB, { option: true }],
  activityBody: ['[[]]', { option: true }],
  historyBody: ['[{"data":{"repository":{"ref":null}}}]', { option: true }],
  meerkat: async (
    {
      initialCore,
      initialReads,
      subscribeDelayMs,
      orchFiles,
      githubBody,
      activityBody,
      historyBody,
    },
    use
  ) => {
    const orch = await fakeOrchestrator(orchFiles, {
      graphql: githubBody,
      activity: activityBody,
      history: historyBody,
    })
    const fake = await startFakeHc({
      terminals: initialCore.terminals,
      reads: initialReads,
      subscribeDelayMs,
    })
    const port = readPort()
    const env: Record<string, string> = {
      ...Object.fromEntries(
        Object.entries(process.env).flatMap(([name, value]) =>
          name.startsWith('MEERKAT_') || value === undefined ? [] : [[name, value]]
        )
      ),
      MEERKAT_HC_SOCKET: fake.socketPath,
      MEERKAT_PORT: port,
      MEERKAT_ORCH_DIR: orch.orchDir,
      MEERKAT_GH_COMMAND: orch.gh,
      MEERKAT_STATE_DIR: join(orch.dir, 'state'),
      MEERKAT_PROJECTS: 'lynx,heron',
    }
    const child = spawn(process.execPath, [MAIN_PATH], { stdio: ['ignore', 'pipe', 'pipe'], env })
    try {
      await waitForStartup(child, port)
      const baseURL = `http://localhost:${port}`
      await use({
        fake,
        baseURL,
        sessionsURL: `${baseURL}/?view=sessions`,
        orchDir: orch.orchDir,
        env,
        cli: (args) => runCli(args, env),
      })
      const rejected = fake.received
        .map((entry) => entry.method)
        .filter((m) => !READ_METHODS.has(m) && !REPLY_METHODS.has(m))
      expect(rejected).toEqual([])
    } finally {
      await stopChild(child)
      await fake.stop()
      await rm(orch.dir, { recursive: true, force: true })
    }
  },
})

export { expect }
