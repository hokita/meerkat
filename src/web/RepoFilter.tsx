import type { ColorOf } from './repoColors'

export interface RepoCount {
  repo: string
  cards: number
}

interface RepoFilterProps {
  repos: readonly RepoCount[]
  total: number
  chosen: string | null
  colorOf: ColorOf
  onChoose: (repo: string | null) => void
}

export function RepoSwatch({ color }: { color: string | null }) {
  if (color === null) return null
  return <span className="repo-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
}

export function RepoFilter({ repos, total, chosen, colorOf, onChoose }: RepoFilterProps) {
  return (
    <div className="repo-filter" role="group" aria-label="Repo">
      <button type="button" aria-pressed={chosen === null} onClick={() => onChoose(null)}>
        All <span className="stage-count">{total}</span>
      </button>
      {repos.map(({ repo, cards }) => (
        <button
          key={repo}
          type="button"
          aria-pressed={chosen === repo}
          onClick={() => onChoose(repo)}
        >
          <RepoSwatch color={colorOf(repo)} />
          {repo} <span className="stage-count">{cards}</span>
        </button>
      ))}
    </div>
  )
}
