const REPO_COLORS = [
  '#d1495b',
  '#a0702a',
  '#3a86c8',
  '#d69a1f',
  '#7a5cc4',
  '#2f9e6e',
  '#c2569b',
  '#5b7083',
  '#6aa84f',
  '#e0734f',
]

export type ColorOf = (repo: string | null) => string | null

export function repoColors(projects: readonly string[]): ColorOf {
  return (repo) => {
    const index = repo === null ? -1 : projects.indexOf(repo)
    return index < 0 ? null : (REPO_COLORS[index % REPO_COLORS.length] ?? null)
  }
}
