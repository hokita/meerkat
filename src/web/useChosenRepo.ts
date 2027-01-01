import { useState } from 'react'

const KEY = 'meerkat.repo'

function stored(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function store(repo: string | null): void {
  try {
    if (repo === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, repo)
  } catch {
    return
  }
}

export function useChosenRepo(): [string | null, (repo: string | null) => void] {
  const [chosen, setChosen] = useState(stored)
  const choose = (repo: string | null): void => {
    store(repo)
    setChosen(repo)
  }
  return [chosen, choose]
}
