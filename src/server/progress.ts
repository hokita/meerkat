import type { RecognizedPrompt } from '../shared/types.js'
import type { HcClient } from './hc/client.js'
import { sanitizeOutput } from './output.js'
import { recognize } from './prompt.js'
import { readScreen } from './read-screen.js'

const MAX_PROGRESS_CHARS = 280

const MARKER = '⏺'
const RESULT_MARKER = '⎿'
const TOOL_CALL_HEAD = /^[A-Za-z][\w-]*(?: [A-Za-z][\w-]*)*\(/
const MCP_TOOL_CALL = '(MCP)('
const SHORTCUTS_FOOTER = '? for shortcuts'
const BOX_DRAWING_ONLY = /^[─-╿ ]+$/
const SPINNER_LINE = /^[·✢✳✶✻✽⠀-⣿] /
const HINT_KEY = String.raw`(?:Esc|Enter|Tab\/Arrow keys|Tab|Space|ctrl\+\w|shift\+\w+|↑\/↓|←\/→)`
const HINT_PART = String.raw`${HINT_KEY} to [a-z][a-z ]*`
const KEY_HINT_FOOTER = new RegExp(String.raw`^\s*${HINT_PART}(?: · ${HINT_PART})*\s*$`)

function normalizeLine(line: string): string {
  return line.replaceAll('\u00a0', ' ').trimEnd()
}

function isResultLine(line: string): boolean {
  return line.trim().startsWith(RESULT_MARKER)
}

function isMarkerLine(line: string): boolean {
  return line === MARKER || line.startsWith(MARKER + ' ')
}

function isChrome(line: string): boolean {
  const trimmed = line.trim()
  return (
    BOX_DRAWING_ONLY.test(line) ||
    /^[│╭╰]/.test(line) ||
    line.startsWith('❯') ||
    trimmed.startsWith('⏵') ||
    trimmed.startsWith(RESULT_MARKER) ||
    trimmed.startsWith(SHORTCUTS_FOOTER) ||
    SPINNER_LINE.test(line)
  )
}

function showsDialog(lines: readonly string[]): boolean {
  return lines.some((line) => KEY_HINT_FOOTER.test(line))
}

export function isVolatileLine(line: string): boolean {
  return line.trim().startsWith('⏵') || SPINNER_LINE.test(line)
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function cap(text: string): string {
  const points = Array.from(text)
  if (points.length <= MAX_PROGRESS_CHARS) return text
  return points.slice(0, MAX_PROGRESS_CHARS - 1).join('') + '…'
}

interface Block {
  text: string
  isToolCall: boolean
}

function readBlock(lines: string[], start: number): Block {
  const head = (lines[start] ?? '').slice(MARKER.length).trim()
  const parts = [head]
  let next = start + 1
  while (next < lines.length) {
    const line = lines[next] ?? ''
    if (!line.startsWith('  ') || line.trim() === '' || isResultLine(line)) break
    parts.push(line)
    next += 1
  }
  while (next < lines.length && (lines[next] ?? '').trim() === '') next += 1
  const followedByResult = next < lines.length && isResultLine(lines[next] ?? '')
  return {
    text: collapse(parts.join(' ')),
    isToolCall: TOOL_CALL_HEAD.test(head) || head.includes(MCP_TOOL_CALL) || followedByResult,
  }
}

export interface ExtractOptions {
  markerOnly?: boolean
}

export function extractProgress(text: string, opts: ExtractOptions = {}): string | null {
  const lines = text.split('\n').map(normalizeLine)
  const blocks: Block[] = []
  lines.forEach((line, index) => {
    if (isMarkerLine(line)) blocks.push(readBlock(lines, index))
  })
  if (blocks.length > 0) {
    const last = blocks.findLast((block) => !block.isToolCall && block.text !== '')
    return last ? cap(last.text) : null
  }
  if (opts.markerOnly === true || showsDialog(lines)) return null
  const fallback = lines.findLast((line) => line.trim() !== '' && !isChrome(line))
  return fallback === undefined ? null : cap(collapse(fallback))
}

export interface ScreenSummary {
  progress: string | null
  question: string | null
}

export function questionOf(prompt: RecognizedPrompt): string | null {
  if (prompt.kind === 'permission') return `${prompt.tool}: ${prompt.question}`
  if (prompt.kind === 'choice') {
    return prompt.header === null ? prompt.question : `${prompt.header}: ${prompt.question}`
  }
  return null
}

export async function readProgress(
  client: HcClient,
  address: string,
  agent: string | null
): Promise<ScreenSummary | null> {
  const read = await readScreen(client, address)
  if (read.kind === 'gone') return null
  const text = sanitizeOutput(read.text).text
  return {
    progress: extractProgress(text, { markerOnly: read.screenOnly }),
    question: questionOf(recognize(text, 'blocked', agent)),
  }
}
