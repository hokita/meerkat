import { isRecord } from '../shared/guards'
import type { ProjectCard, Stage } from '../shared/projects'

export interface TicketEnv {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  token: () => string
}

const TITLE_MAX = 200
const SESSION_CARD = 'session:'

export function browserTicketEnv(): TicketEnv {
  return {
    fetch: (url, init) => globalThis.fetch(url, init),
    token: () =>
      document.querySelector('meta[name="meerkat-token"]')?.getAttribute('content') ?? '',
  }
}

export function canMove(card: ProjectCard): boolean {
  return card.ticket !== null || card.worker !== null
}

function requestFor(
  card: ProjectCard,
  stage: Stage
): { url: string; method: string; body: unknown } {
  if (card.ticket !== null) {
    return { url: `/api/tickets/${card.ticket}`, method: 'PATCH', body: { status: stage } }
  }
  const session = card.worker?.name ?? card.worker?.address ?? null
  const title = card.id.startsWith(SESSION_CARD) && session !== null ? session : card.title
  return {
    url: '/api/tickets',
    method: 'POST',
    body: { title: title.slice(0, TITLE_MAX), project: card.repo, session, status: stage },
  }
}

async function messageOf(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (isRecord(body) && typeof body.message === 'string') return body.message
  } catch {
    return `Meerkat answered ${response.status}`
  }
  return `Meerkat answered ${response.status}`
}

export async function moveCard(
  card: ProjectCard,
  stage: Stage,
  env: TicketEnv
): Promise<string | null> {
  const { url, method, body } = requestFor(card, stage)
  let response: Response
  try {
    response = await env.fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Meerkat-Token': env.token() },
      body: JSON.stringify(body),
    })
  } catch {
    return `Could not move ${card.title}: Meerkat is not reachable`
  }
  return response.ok ? null : `Could not move ${card.title}: ${await messageOf(response)}`
}
