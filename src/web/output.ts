const THREE_OR_MORE_BLANK_LINES = /\n(?:[ \t]*\n){3,}/g

export function displayOutput(text: string): string {
  return text.replace(THREE_OR_MORE_BLANK_LINES, '\n\n')
}
