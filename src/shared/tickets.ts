import type { Stage } from './projects.js'

export interface Ticket {
  id: string
  title: string
  project: string | null
  status: Stage
  session: string | null
  link: string | null
  createdAt: string
  updatedAt: string
}

export interface TicketFields {
  title: string
  project: string | null
  status: Stage
  session: string | null
  link: string | null
}

export interface ListedTicket extends Ticket {
  needsYou: boolean
  waiting: number[]
}
