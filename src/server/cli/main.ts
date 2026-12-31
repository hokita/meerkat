import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { runCli } from './ticket.js'

const DEFAULT_PORT = 4321

async function readToken(file: string): Promise<string | null> {
  try {
    const token = (await readFile(file, 'utf8')).trim()
    return token === '' ? null : token
  } catch {
    return null
  }
}

const stateDir =
  process.env.MEERKAT_STATE_DIR ?? path.join(os.homedir(), '.local', 'state', 'meerkat')
const tokenPath = path.join(stateDir, 'token')

process.exitCode = await runCli(process.argv.slice(2), {
  port: Number(process.env.MEERKAT_PORT ?? DEFAULT_PORT),
  readToken: () => readToken(tokenPath),
  tokenPath,
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})
