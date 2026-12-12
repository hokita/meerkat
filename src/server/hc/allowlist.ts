export const READ_METHODS: ReadonlySet<string> = new Set([
  'terminal.list',
  'terminal.read',
  'events.subscribe',
])

export const REPLY_METHODS: ReadonlySet<string> = new Set(['terminal.send', 'terminal.keys'])

export class MethodNotAllowedError extends Error {
  readonly method: string

  constructor(method: string) {
    super(`hc method not allowed: ${method}`)
    this.name = 'MethodNotAllowedError'
    this.method = method
  }
}

export function assertReadAllowed(method: string): void {
  if (!READ_METHODS.has(method)) {
    throw new MethodNotAllowedError(method)
  }
}

export function assertReplyAllowed(method: string): void {
  if (!REPLY_METHODS.has(method)) {
    throw new MethodNotAllowedError(method)
  }
}
