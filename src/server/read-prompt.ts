import type { Prompt } from '../shared/types.js'
import { withFingerprint } from './fingerprint.js'
import type { HcClient } from './hc/client.js'
import { sanitizeOutput } from './output.js'
import { recognize } from './prompt.js'
import { readScreen } from './read-screen.js'
import type { Supervisor } from './supervisor.js'

const SHOWN_LINES = 40

export interface ReadPromptOptions {
  client: HcClient
  supervisor: Pick<Supervisor, 'card'>
}

export interface PromptRead {
  text: string
  truncated: boolean
  prompt: Prompt
}

export async function readPrompt(
  opts: ReadPromptOptions,
  address: string
): Promise<PromptRead | 'gone' | 'changed'> {
  const card = opts.supervisor.card(address)
  if (card === undefined) return 'gone'
  const read = await readScreen(opts.client, address)
  if (read.kind === 'gone') return 'gone'
  const sanitized = sanitizeOutput(read.text)
  const text = sanitized.text
  const recognized = recognize(text, card.status, card.agent)
  const after = opts.supervisor.card(address)
  if (after === undefined) return 'gone'
  if (after.statusEpoch !== card.statusEpoch) return 'changed'
  const prompt = withFingerprint(
    { address: card.address, statusEpoch: card.statusEpoch, text },
    recognized
  )
  const lines = text.split('\n')
  return {
    text: lines.slice(-SHOWN_LINES).join('\n'),
    truncated: read.truncated || sanitized.clipped || lines.length > SHOWN_LINES,
    prompt,
  }
}
