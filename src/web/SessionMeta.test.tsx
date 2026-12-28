import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Card } from '../shared/types'
import { SessionMeta } from './SessionMeta'

const now = 1_000_000_000

function card(overrides: Partial<Card> = {}): Card {
  return {
    address: 't7',
    where: 'api / 2',
    name: 'refactor auth',
    repo: 'acme/api',
    title: 'claude: fixing tests',
    status: 'working',
    since: now - 60_000,
    sinceIsLowerBound: false,
    progress: null,
    agent: 'claude-code',
    statusEpoch: 0,
    lastReply: null,
    question: null,
    ...overrides,
  }
}

describe('SessionMeta', () => {
  it('shows the address with the Herdr label and the repo', () => {
    render(<SessionMeta card={card()} now={now} />)
    expect(screen.getByText('t7 · api / 2')).toHaveClass('meta-place')
    expect(screen.getByText('acme/api')).toHaveClass('meta-repo')
  })

  it('shows only the address when the terminal has no place in the window', () => {
    render(<SessionMeta card={card({ where: null })} now={now} />)
    expect(screen.getByText('t7')).toHaveClass('meta-place')
  })

  it('hides the repo when the Herdr label already starts with it', () => {
    render(<SessionMeta card={card({ repo: 'api', where: 'api / 2' })} now={now} />)
    expect(screen.queryByText('api')).not.toBeInTheDocument()
  })

  it('keeps the repo when the Herdr label only shares a prefix with it', () => {
    render(<SessionMeta card={card({ repo: 'api', where: 'api-docs / 1' })} now={now} />)
    expect(screen.getByText('api')).toBeInTheDocument()
  })

  it('shows the progress sentence and its age', () => {
    render(
      <SessionMeta
        card={card({
          progress: { text: 'Parser tests pass.', since: now - 12_000, sinceIsLowerBound: false },
        })}
        now={now}
      />
    )
    expect(screen.getByText('Parser tests pass.')).toHaveClass('meta-progress')
    expect(screen.getByText('updated 12s ago')).toBeInTheDocument()
  })

  it('marks a first-seen progress age as a lower bound', () => {
    render(
      <SessionMeta
        card={card({
          progress: { text: 'Working.', since: now - 180_000, sinceIsLowerBound: true },
        })}
        now={now}
      />
    )
    expect(screen.getByText('updated ≥ 3m ago')).toBeInTheDocument()
  })

  it('shows nothing extra without progress or a last reply', () => {
    const { container } = render(<SessionMeta card={card()} now={now} />)
    expect(screen.queryByText(/^updated /)).toBeNull()
    expect(container.querySelector('.meta-progress')).toBeNull()
    expect(container.querySelector('.meta-last-reply')).toBeNull()
  })

  it('ticks the progress age with now', () => {
    const c = card({ progress: { text: 'Going.', since: now, sinceIsLowerBound: false } })
    const { rerender } = render(<SessionMeta card={c} now={now} />)
    rerender(<SessionMeta card={c} now={now + 60_000} />)
    expect(screen.getByText('updated 1m ago')).toBeInTheDocument()
  })

  it('shows the last reply with its age', () => {
    render(
      <SessionMeta
        card={card({ lastReply: { summary: 'Answered "Yes"', at: now - 8_000, epoch: 0 } })}
        now={now}
      />
    )
    expect(screen.getByText('Answered "Yes" from Meerkat · 8s ago')).toHaveClass('meta-last-reply')
  })

  it('renders progress and the last reply as text, not HTML', () => {
    const { container } = render(
      <SessionMeta
        card={card({
          progress: { text: '<b>x</b>', since: now, sinceIsLowerBound: false },
          lastReply: { summary: 'Typed "<i>y</i>"', at: now, epoch: 0 },
        })}
        now={now}
      />
    )
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument()
    expect(screen.getByText('Typed "<i>y</i>" from Meerkat · 0s ago')).toBeInTheDocument()
    expect(container.querySelector('b, i')).toBeNull()
  })
})
