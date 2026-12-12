export const MARKER = '❯'

const RULE = /^─{3,}$/
const OPTION_LINE = /^(\s*)(❯\s+)?([1-9]\d*)\.\s+(.+)$/
const MAX_OPTIONS = 9
const MIN_OPTIONS = 2

export interface ParsedOption {
  n: number
  label: string
  description: string | null
}

export interface OptionGroup {
  start: number
  options: ParsedOption[]
}

interface OptionLine {
  n: number
  label: string
  marked: boolean
  digitColumn: number
}

export function screenLines(text: string): string[] {
  return text.split('\n').map((line) => line.replaceAll(' ', ' ').trimEnd())
}

export function isRule(line: string): boolean {
  return RULE.test(line)
}

export function ruleIndices(lines: string[]): number[] {
  return lines.flatMap((line, index) => (isRule(line) ? [index] : []))
}

export function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function isBlank(line: string): boolean {
  return line.trim() === ''
}

export function trimBlankEdges(lines: string[]): string[] {
  const first = lines.findIndex((line) => !isBlank(line))
  if (first === -1) return []
  const last = lines.findLastIndex((line) => !isBlank(line))
  return lines.slice(first, last + 1)
}

export function parseOptionLine(line: string): OptionLine | null {
  const match = OPTION_LINE.exec(line)
  if (!match) return null
  const indent = match[1] ?? ''
  const marker = match[2] ?? ''
  return {
    n: Number(match[3]),
    label: (match[4] ?? '').trim(),
    marked: marker !== '',
    digitColumn: indent.length + marker.length,
  }
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

export function parseOptionGroup(body: string[]): OptionGroup | null {
  const start = body.findLastIndex((line) => parseOptionLine(line)?.n === 1)
  if (start === -1) return null
  const options: ParsedOption[] = []
  const descriptions: string[][] = []
  let marked = 0
  let column = 0
  for (const line of body.slice(start)) {
    const option = parseOptionLine(line)
    if (option) {
      if (option.n !== options.length + 1) return null
      if (option.marked) marked += 1
      column = option.digitColumn
      options.push({ n: option.n, label: option.label, description: null })
      descriptions.push([])
      continue
    }
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith(MARKER) || indentOf(line) <= column) return null
    descriptions.at(-1)?.push(trimmed)
  }
  if (marked !== 1 || options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) return null
  return {
    start,
    options: options.map((option, index) => {
      const lines = descriptions[index] ?? []
      return { ...option, description: lines.length > 0 ? lines.join(' ') : null }
    }),
  }
}
