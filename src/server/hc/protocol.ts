import type { AgentStatus } from '../../shared/types.js'

export interface HcAgent {
  address: string
  name: string | null
  status: AgentStatus
  statusMs: number | null
  app: string | null
  title: string | null
  cwd: string
  where: string | null
}

export class HcProtocolError extends Error {
  readonly kind: string

  constructor(kind: string, message: string) {
    super(message)
    this.name = 'HcProtocolError'
    this.kind = kind
  }
}

export type StreamItem =
  | { kind: 'status'; address: string; status: AgentStatus; statusMs: number | null }
  | { kind: 'title'; address: string; title: string | null }
  | { kind: 'topology' }
  | { kind: 'alive' }
  | { kind: 'missed' }
  | { kind: 'error' }
  | { kind: 'malformed' }

export type ReadResult =
  { kind: 'ok'; text: string; complete: boolean; screenOnly: boolean } | { kind: 'gone' }

type JsonObject = Record<string, unknown>

const STATUSES: readonly AgentStatus[] = ['idle', 'working', 'blocked', 'done', 'error']
const LOCAL_ADDRESS = /^t[0-9a-z]+$/
const TOPOLOGY_EVENTS: ReadonlySet<string> = new Set([
  'created',
  'lost',
  'restarted',
  'finished',
  'removed',
  'labels',
])
const GONE_KINDS: ReadonlySet<string> = new Set(['not_found', 'finished'])

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function malformed(detail: string): HcProtocolError {
  return new HcProtocolError('malformed', `Malformed hc response: ${detail}`)
}

function parseEnvelope(line: string): JsonObject {
  let envelope: unknown
  try {
    envelope = JSON.parse(line)
  } catch {
    throw malformed('not valid JSON')
  }
  if (!isObject(envelope)) throw malformed('not an object')
  return envelope
}

function errorOf(envelope: JsonObject): HcProtocolError | null {
  const error = envelope['error']
  if (!isObject(error)) return null
  const data = error['data']
  const kind = (isObject(data) ? asString(data['kind']) : null) ?? 'malformed'
  return new HcProtocolError(kind, asString(error['message']) ?? kind)
}

function resultOf(line: string): JsonObject {
  const envelope = parseEnvelope(line)
  const error = errorOf(envelope)
  if (error) throw error
  const result = envelope['result']
  if (!isObject(result)) throw malformed('missing result')
  return result
}

function statusWord(status: unknown): AgentStatus | null {
  if (!isObject(status)) return null
  const word = asString(status['state'])
  if (word === null) return null
  return STATUSES.find((known) => known === word) ?? 'unknown'
}

function parseAgent(record: JsonObject): HcAgent | null {
  const address = asString(record['address'])
  const cwd = asString(record['cwd'])
  const status = statusWord(record['status'])
  if (address === null || !LOCAL_ADDRESS.test(address) || cwd === null || status === null) {
    return null
  }
  if (record['state'] !== 'live') return null
  const statusRecord = record['status']
  const foreground = record['foreground']
  const labels = record['labels']
  return {
    address,
    name: asString(record['name']),
    status,
    statusMs: asNumber(record['status_ms']),
    app: isObject(statusRecord) ? asString(statusRecord['app']) : null,
    title: asString(record['title']) || null,
    cwd: (isObject(foreground) ? asString(foreground['cwd']) : null) ?? cwd,
    where: isObject(labels) ? asString(labels['where']) : null,
  }
}

function agentsOf(result: JsonObject): HcAgent[] {
  const terminals = result['terminals']
  if (!Array.isArray(terminals)) throw malformed('missing array field terminals')
  return terminals.flatMap((record) => {
    const agent = isObject(record) ? parseAgent(record) : null
    return agent === null ? [] : [agent]
  })
}

export function parseListResponse(line: string): HcAgent[] {
  return agentsOf(resultOf(line))
}

export function parseSubscribeResult(line: string): HcAgent[] {
  return agentsOf(resultOf(line))
}

function parseEvent(params: unknown): StreamItem {
  if (!isObject(params)) return { kind: 'malformed' }
  const type = asString(params['type'])
  const address = asString(params['terminal'])
  const data = params['data']
  if (type === null || address === null || !isObject(data)) return { kind: 'malformed' }
  if (type === 'status') {
    const status = statusWord(data['status'])
    if (status === null) return { kind: 'topology' }
    return { kind: 'status', address, status, statusMs: asNumber(data['status_ms']) }
  }
  if (type === 'title') {
    const title = asString(data['title'])
    return title === null ? { kind: 'topology' } : { kind: 'title', address, title: title || null }
  }
  return TOPOLOGY_EVENTS.has(type) ? { kind: 'topology' } : { kind: 'alive' }
}

export function parseStreamLine(line: string): StreamItem {
  let envelope: JsonObject
  try {
    envelope = parseEnvelope(line)
  } catch {
    return { kind: 'malformed' }
  }
  if (errorOf(envelope) !== null) return { kind: 'error' }
  const method = envelope['method']
  if (method === 'event') return parseEvent(envelope['params'])
  if (method === 'heartbeat') return { kind: 'alive' }
  if (method === 'missed') return { kind: 'missed' }
  return { kind: 'malformed' }
}

export function parseReadResponse(line: string): ReadResult {
  let result: JsonObject
  try {
    result = resultOf(line)
  } catch (error) {
    if (error instanceof HcProtocolError && GONE_KINDS.has(error.kind)) return { kind: 'gone' }
    throw error
  }
  const text = asString(result['text'])
  if (text === null) throw malformed('missing string field text')
  const why = result['why']
  return {
    kind: 'ok',
    text,
    complete: result['complete'] === true,
    screenOnly: typeof why === 'string',
  }
}

export function parseReplyResponse(line: string): void {
  if (asNumber(resultOf(line)['turn']) === null) throw malformed('missing number field turn')
}
