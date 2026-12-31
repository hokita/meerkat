export class UsageError extends Error {}

export type FlagKind = 'text' | 'list' | 'switch'

export type Flags = Partial<Record<string, string | string[] | true>>

export function readFlags(
  args: readonly string[],
  spec: Readonly<Record<string, FlagKind>>
): Flags {
  const flags: Flags = {}
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i] ?? ''
    const name = flag.replace(/^--/, '')
    const kind = spec[name]
    if (!flag.startsWith('--') || kind === undefined) throw new UsageError()
    if (kind === 'switch') {
      flags[name] = true
      continue
    }
    const value = args[i + 1]
    if (value === undefined) throw new UsageError()
    i += 1
    const before = flags[name]
    flags[name] = kind === 'list' ? [...(Array.isArray(before) ? before : []), value] : value
  }
  return flags
}

export function text(flags: Flags, name: string): string | undefined {
  const value = flags[name]
  return typeof value === 'string' ? value : undefined
}

export function list(flags: Flags, name: string): string[] | undefined {
  const value = flags[name]
  return Array.isArray(value) ? value : undefined
}

const WHOLE_NUMBER = /^[1-9][0-9]{0,8}$/

export function wholeNumber(value: string | undefined): number {
  if (value === undefined || !WHOLE_NUMBER.test(value)) throw new UsageError()
  return Number(value)
}
