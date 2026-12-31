import { execFile } from 'node:child_process'
import { basename } from 'node:path'

export type Activity = 'codex' | 'checks'

export interface Proc {
  pid: number
  ppid: number
  command: string
}

const PS_LINE = /^\s*(\d+)\s+(\d+)\s(.*)$/
const PS_TIMEOUT_MS = 5000
const RUNTIMES = new Set(['node', 'python', 'python3'])
const PACKAGE_MANAGERS = new Set(['npm', 'npm-cli.js', 'pnpm', 'yarn'])
const CHECK_SCRIPTS =
  /^(test|t|lint|lint:\S+|typecheck|build|format:check|test:\S+|check|check:\S+)$/
const CHECK_TOOLS = new Set([
  'vitest',
  'vitest.mjs',
  'eslint',
  'eslint.js',
  'tsc',
  'prettier',
  'prettier.cjs',
  'knip',
  'knip.js',
  'pytest',
])
const CHECK_SUBCOMMANDS: ReadonlyMap<string, string> = new Map([
  ['playwright', 'test'],
  ['go', 'test'],
  ['swift', 'test'],
  ['cargo', 'test'],
  ['xcodebuild', 'test'],
])
const CODEX_SCRIPT = 'codex-companion.mjs'

interface Invocation {
  program: string
  args: string[]
}

function invocation(command: string): Invocation | null {
  const tokens = command.split(/\s+/).filter((token) => token !== '')
  const [first, ...rest] = tokens
  if (first === undefined) return null
  const name = basename(first)
  if (!RUNTIMES.has(name)) return { program: name, args: rest }
  const [script, ...args] = rest[0] === '-m' ? rest.slice(1) : rest
  return script === undefined ? null : { program: basename(script), args }
}

function packageScript(args: readonly string[]): string | undefined {
  return args[0] === 'run' ? args[1] : args[0]
}

export function classify(command: string): Activity | null {
  const call = invocation(command)
  if (call === null) return null
  const { program, args } = call
  if ((program === CODEX_SCRIPT || program === 'codex') && args[0] === 'review') return 'codex'
  if (CHECK_TOOLS.has(program)) return 'checks'
  const subcommand = CHECK_SUBCOMMANDS.get(program)
  if (subcommand !== undefined && subcommand === args[0]) return 'checks'
  const script = PACKAGE_MANAGERS.has(program) ? packageScript(args) : undefined
  return script !== undefined && CHECK_SCRIPTS.test(script) ? 'checks' : null
}

export function parsePs(text: string): Proc[] {
  return text.split('\n').flatMap((line) => {
    const match = PS_LINE.exec(line)
    if (match === null) return []
    return [{ pid: Number(match[1]), ppid: Number(match[2]), command: (match[3] ?? '').trim() }]
  })
}

function descendants(procs: readonly Proc[], root: number): Proc[] {
  const found: Proc[] = []
  let frontier = new Set([root])
  while (frontier.size > 0) {
    const next = procs.filter((proc) => frontier.has(proc.ppid))
    found.push(...next)
    frontier = new Set(next.map((proc) => proc.pid))
  }
  return found
}

export function activityUnder(procs: readonly Proc[], pid: number): Activity | null {
  const seen = new Set(descendants(procs, pid).map((proc) => classify(proc.command)))
  if (seen.has('codex')) return 'codex'
  return seen.has('checks') ? 'checks' : null
}

export function readProcesses(): Promise<Proc[]> {
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-axo', 'pid=,ppid=,command='],
      { timeout: PS_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve(error === null ? parsePs(stdout) : [])
    )
  })
}
