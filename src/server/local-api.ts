import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isRecord } from '../shared/guards.js'

export interface LocalApiDeps {
  port: number
  readToken: () => Promise<string | null>
  tokenPath: string
}

export interface Answer {
  status: number
  body: unknown
}

const DEFAULT_PORT = 4321

export class MeerkatClientError extends Error {}

export async function request(
  deps: LocalApiDeps,
  method: string,
  route: string,
  body?: unknown
): Promise<Answer> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    const token = await deps.readToken()
    if (token === null) {
      throw new MeerkatClientError(`no token at ${deps.tokenPath}; start Meerkat first`)
    }
    headers['Content-Type'] = 'application/json'
    headers['X-Meerkat-Token'] = token
  }
  let response: Response
  try {
    response = await fetch(`http://localhost:${deps.port}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new MeerkatClientError(`Meerkat is not running on localhost:${deps.port}`)
  }
  const text = await response.text()
  return { status: response.status, body: text === '' ? null : JSON.parse(text) }
}

export function refusal(
  answer: Answer,
  store: string,
  notFound: string | null
): MeerkatClientError {
  if (answer.status === 404 && notFound !== null) return new MeerkatClientError(notFound)
  if (answer.status === 503) {
    return new MeerkatClientError(`the ${store} file is broken; fix it and retry`)
  }
  if (answer.status === 403) {
    return new MeerkatClientError('Meerkat refused the token; restart Meerkat')
  }
  const { body } = answer
  const message = isRecord(body) && typeof body.message === 'string' ? body.message : null
  return new MeerkatClientError(message ?? `Meerkat answered ${answer.status}`)
}

async function readTokenFile(file: string): Promise<string | null> {
  try {
    const token = (await readFile(file, 'utf8')).trim()
    return token === '' ? null : token
  } catch {
    return null
  }
}

export function localApiDeps(env: NodeJS.ProcessEnv): LocalApiDeps {
  const stateDir = env.MEERKAT_STATE_DIR ?? path.join(os.homedir(), '.local', 'state', 'meerkat')
  const tokenPath = path.join(stateDir, 'token')
  return {
    port: Number(env.MEERKAT_PORT ?? DEFAULT_PORT),
    readToken: () => readTokenFile(tokenPath),
    tokenPath,
  }
}
