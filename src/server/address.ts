const ADDRESS = /^t[0-9a-z]+$/

export function decodeSegment(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

export function addressFromSegment(segment: string): string | null {
  const decoded = decodeSegment(segment)
  return decoded !== null && ADDRESS.test(decoded) ? decoded : null
}
