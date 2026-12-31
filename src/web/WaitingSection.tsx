import type { ReactNode } from 'react'
import type { WaitingCard } from '../shared/waiting'

const SINCE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const HEADING_ID = 'waiting-heading'

export function waitingId(n: number): string {
  return `waiting-${n}`
}

function sinceLabel(since: string): string {
  return `since ${SINCE.format(new Date(`${since}T00:00:00Z`))}`
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Recorded({ value }: { value: string | null }) {
  return value === null ? <span className="unrecorded">Not recorded</span> : value
}

function Options({ options }: { options: string[] | null }) {
  if (options === null) return <Recorded value={null} />
  if (options.length === 0) return 'None: one action to do'
  return (
    <ol>
      {options.map((option) => (
        <li key={option}>{option}</li>
      ))}
    </ol>
  )
}

function WaitingCardView({ item }: { item: WaitingCard }) {
  const isAction = item.options !== null && item.options.length === 0
  return (
    <li className="waiting-card" id={waitingId(item.n)}>
      <div className="waiting-card-head">
        <span className="waiting-number">{item.n}</span>
        {item.project !== null && <span>{item.project}</span>}
        {item.since !== null && <span className="waiting-since">{sinceLabel(item.since)}</span>}
      </div>
      <p className="waiting-title">{item.title}</p>
      <dl className="waiting-facts">
        <Fact label="Options">
          <Options options={item.options} />
        </Fact>
        {!isAction && (
          <Fact label="Recommended">
            <Recorded value={item.recommendation} />
          </Fact>
        )}
        <Fact label="Impact">
          <Recorded value={item.impact} />
        </Fact>
      </dl>
      {item.detail !== null && (
        <details className="waiting-detail">
          <summary>Steps</summary>
          <p>{item.detail}</p>
        </details>
      )}
      {(item.ticket !== null || item.link !== null) && (
        <div className="project-chips">
          {item.ticket !== null && <span className="pill pill-idle">Ticket {item.ticket}</span>}
          {item.link !== null && (
            <a className="pill pill-idle" href={item.link} target="_blank" rel="noreferrer">
              Plan
            </a>
          )}
        </div>
      )}
    </li>
  )
}

export function WaitingSection({ items }: { items: readonly WaitingCard[] }) {
  return (
    <section className="waiting" aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID}>
        Waiting for your reply <span className="stage-count">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="stage-empty">Nothing is waiting for your reply.</p>
      ) : (
        <ul className="waiting-cards">
          {items.map((item) => (
            <WaitingCardView key={item.n} item={item} />
          ))}
        </ul>
      )}
    </section>
  )
}
