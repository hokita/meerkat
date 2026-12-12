import type { HcClient } from './hc/client.js'
import { parseReadResponse } from './hc/protocol.js'

export const RECENT_LINES = 120

export type ScreenRead =
  { kind: 'gone' } | { kind: 'ok'; text: string; truncated: boolean; screenOnly: boolean }

export async function readScreen(client: HcClient, address: string): Promise<ScreenRead> {
  const read = parseReadResponse(
    await client.request('terminal.read', { terminal: address, lines: RECENT_LINES })
  )
  if (read.kind === 'gone') return read
  return { kind: 'ok', text: read.text, truncated: !read.complete, screenOnly: read.screenOnly }
}
