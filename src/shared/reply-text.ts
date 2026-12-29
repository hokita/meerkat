export const MAX_REPLY_CHARS = 4000

export type ReplyTextProblem = 'empty' | 'too_long' | 'line_break' | 'control'

const CONTROL = /\p{Cc}/u
const CONTROL_EXCEPT_NEWLINE = /(?!\n)\p{Cc}/u

export function replyTextProblem(text: string, newlines: boolean): ReplyTextProblem | null {
  const trimmed = text.trim()
  const length = [...trimmed].length
  if (length === 0) return 'empty'
  if (length > MAX_REPLY_CHARS) return 'too_long'
  if (!newlines && trimmed.includes('\n')) return 'line_break'
  if ((newlines ? CONTROL_EXCEPT_NEWLINE : CONTROL).test(trimmed)) return 'control'
  return null
}
