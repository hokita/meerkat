import type { WaitingItem } from '../shared/projects'

export function WaitingList({ items }: { items: readonly WaitingItem[] }) {
  if (items.length === 0) return null
  const heading = `${items.length} waiting for you`
  return (
    <section className="waiting-list" aria-labelledby="waiting-heading">
      <h2 id="waiting-heading">{heading}</h2>
      <ol>
        {items.map((item) => (
          <li key={item.n}>
            <span className="waiting-number">{item.n}</span>
            <span className="waiting-repo">{item.repo ?? 'General'}</span>
            <span className="waiting-text">{item.text}</span>
            {item.plan !== null && (
              <a className="pill pill-idle" href={item.plan} target="_blank" rel="noreferrer">
                Plan
              </a>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
