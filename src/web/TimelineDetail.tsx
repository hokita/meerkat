import { useState, type ReactNode } from 'react'
import type { Bin, BinEvents } from './timelineBins'
import { binName, clockTime, deployLabel, landingLabel, taskStatusLabel } from './timelineLabels'

interface TimelineDetailProps {
  name: string
  bin: Bin
  events: BinEvents
}

const FIRST_SHOWN = 12

interface Entry {
  key: string
  at: string
  body: ReactNode
}

function entries({ landings, deploys }: BinEvents): Entry[] {
  return [
    ...landings.map((landing) => ({
      key: `landing:${landing.id}`,
      at: landing.at,
      body: (
        <>
          {landingLabel(landing.kind)}{' '}
          <a href={landing.url} target="_blank" rel="noreferrer">
            {landing.sha.slice(0, 7)}
          </a>
        </>
      ),
    })),
    ...deploys.map((deploy) => ({
      key: `deploy:${deploy.id}`,
      at: deploy.at,
      body: (
        <a href={deploy.url} target="_blank" rel="noreferrer" className={`result-${deploy.result}`}>
          {deployLabel(deploy)}
        </a>
      ),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))
}

export function TimelineDetail({ name, bin, events }: TimelineDetailProps) {
  const [all, setAll] = useState(false)
  const list = entries(events)
  const hidden = all ? 0 : Math.max(0, list.length - FIRST_SHOWN)
  const headingId = 'timeline-detail-heading'
  return (
    <section className="timeline-detail" aria-labelledby={headingId}>
      <h3 id={headingId}>
        {name}, {binName(bin)}
      </h3>
      {list.length === 0 && events.tasks.length === 0 && (
        <p className="timeline-quiet">No landings, deploys or tasks</p>
      )}
      {list.length > 0 && (
        <ul className="timeline-events">
          {list.slice(0, list.length - hidden).map((entry) => (
            <li key={entry.key}>
              <span className="timeline-time">{clockTime(entry.at)}</span>
              <span>{entry.body}</span>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button type="button" className="button" onClick={() => setAll(true)}>
          Show {hidden} more
        </button>
      )}
      {events.tasks.length > 0 && (
        <ul className="timeline-events">
          {events.tasks.map((task) => (
            <li key={`${task.date}:${task.title}`}>
              <span className="timeline-time">{taskStatusLabel(task.status)}</span>
              <span>{task.title}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
