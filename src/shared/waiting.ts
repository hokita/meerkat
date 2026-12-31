export const WAITING_STATUSES = ['open', 'closed'] as const

export type WaitingStatus = (typeof WAITING_STATUSES)[number]

export interface WaitingFields {
  title: string
  project: string | null
  options: string[] | null
  recommendation: string | null
  impact: string | null
  detail: string | null
  ticket: string | null
  link: string | null
}

export interface WaitingCard extends WaitingFields {
  n: number
  since: string | null
}

export interface WaitingItem extends WaitingCard {
  since: string
  status: WaitingStatus
  closedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WaitingChange extends Partial<WaitingFields> {
  status?: WaitingStatus
}
