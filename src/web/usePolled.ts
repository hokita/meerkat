import { useEffect, useState } from 'react'

export type Polled<T> =
  { state: 'loading' } | { state: 'ok'; view: T } | { state: 'lost'; view: T | null }

export type FetchJson = (url: string) => Promise<Response>

async function load<T>(
  url: string,
  parse: (body: unknown) => T | null,
  fetchJson: FetchJson
): Promise<T | null> {
  try {
    const response = await fetchJson(url)
    return response.ok ? parse(await response.json()) : null
  } catch {
    return null
  }
}

export function usePolled<T>(
  url: string,
  parse: (body: unknown) => T | null,
  intervalFor: (view: T | null) => number,
  fetchJson: FetchJson
): Polled<T> {
  const [polled, setPolled] = useState<Polled<T>>({ state: 'loading' })

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function refresh(): Promise<T | null> {
      const view = await load(url, parse, fetchJson)
      if (live) {
        setPolled((previous) => {
          if (view !== null) return { state: 'ok', view }
          return { state: 'lost', view: previous.state === 'loading' ? null : previous.view }
        })
      }
      return view
    }
    async function tick(): Promise<void> {
      const view = await refresh()
      if (live) timer = setTimeout(() => void tick(), intervalFor(view))
    }
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh()
    }
    void tick()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [url, parse, intervalFor, fetchJson])

  return polled
}
