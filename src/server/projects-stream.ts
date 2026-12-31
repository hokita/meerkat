import type http from 'node:http'
import type { SupervisorState } from './supervisor.js'

export interface ProjectsStreamOptions {
  view: () => unknown
  onChange: (listener: (state: SupervisorState) => void) => () => void
  tickMs: number
  heartbeatMs: number
}

export function streamProjects(res: http.ServerResponse, opts: ProjectsStreamOptions): void {
  let sent = ''
  const send = (): void => {
    const next = JSON.stringify(opts.view())
    if (next === sent) return
    sent = next
    res.write(`event: projects\ndata: ${next}\n\n`)
  }
  res.write('retry: 2000\n')
  send()
  const unsubscribe = opts.onChange(send)
  const tick = setInterval(send, opts.tickMs)
  const heartbeat = setInterval(() => res.write(': ping\n\n'), opts.heartbeatMs)
  res.on('close', () => {
    unsubscribe()
    clearInterval(tick)
    clearInterval(heartbeat)
  })
}
