import { REPLY_KEYS, type ReplyKey } from '../../shared/types.js'
import { assertReplyAllowed } from './allowlist.js'
import { jsonRpcLine, requestLine } from './client.js'
import { HcProtocolError, parseReplyResponse } from './protocol.js'

export interface ReplySender {
  send(address: string, text: string, force: boolean): Promise<void>
  keys(address: string, keys: readonly ReplyKey[]): Promise<void>
}

export interface ReplySenderOptions {
  socketPath: string
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 75_000

function isReplyKey(key: string): key is ReplyKey {
  return REPLY_KEYS.some((allowed) => allowed === key)
}

export function createReplySender(opts: ReplySenderOptions): ReplySender {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let counter = 0

  async function call(method: string, params: object): Promise<void> {
    assertReplyAllowed(method)
    counter += 1
    const payload = jsonRpcLine(`meerkat-reply-${counter}`, method, params)
    parseReplyResponse(await requestLine(opts.socketPath, payload, timeoutMs))
  }

  return {
    send: (address, text, force) =>
      call(
        'terminal.send',
        force ? { terminal: address, text, force } : { terminal: address, text }
      ),
    async keys(address, keys) {
      const bad = keys.find((key) => !isReplyKey(key))
      if (bad !== undefined) throw new HcProtocolError('invalid_key', `key not allowed: ${bad}`)
      await call('terminal.keys', { terminal: address, keys })
    },
  }
}
