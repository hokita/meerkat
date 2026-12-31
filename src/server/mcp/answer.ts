import { MeerkatClientError } from '../local-api.js'

export async function answer<T extends Record<string, unknown>>(work: () => Promise<T>) {
  try {
    const structuredContent = await work()
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }],
      structuredContent,
    }
  } catch (error) {
    if (!(error instanceof MeerkatClientError)) throw error
    return { isError: true, content: [{ type: 'text' as const, text: error.message }] }
  }
}
