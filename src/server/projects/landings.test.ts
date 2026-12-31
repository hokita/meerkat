import { describe, expect, it } from 'vitest'
import type { Deploy } from '../../shared/timeline.js'
import type { RepoEvents } from '../timeline/github-events.js'
import type { Commit } from '../timeline/github-history.js'
import { landingCards } from './landings.js'

const NOW = Date.parse('2026-12-31T06:00:00Z')

function commit(sha: string, at: string, subject = `change ${sha}`): Commit {
  return { sha, parents: [], subject, at, url: `https://github.com/hokita/lynx/commit/${sha}` }
}

function deploy(sha: string, result: Deploy['result']): Deploy {
  return { id: `${sha}-${result}`, at: '', workflow: 'Deploy', result, url: 'r', sha }
}

function events(partial: Partial<RepoEvents>): RepoEvents {
  return { landings: [], deploys: [], commits: [], pending: [], passed: [], failed: [], ...partial }
}

function cardsOf(repoEvents: RepoEvents) {
  return landingCards(new Map([['lynx', repoEvents]]), NOW)
}

describe('landingCards', () => {
  it('groups the commits of one repo and day into a card titled by the newest', () => {
    const { cards } = cardsOf(
      events({
        commits: [
          commit('a1', '2026-12-30T03:00:00Z', 'Add grinds'),
          commit('a2', '2026-12-30T04:00:00Z', 'Add flips'),
          commit('b1', '2026-12-29T03:00:00Z', 'Add carves'),
        ],
        passed: ['a2', 'b1'],
        deploys: [deploy('a2', 'success')],
      })
    )
    expect(cards).toEqual([
      expect.objectContaining({
        id: 'landing:lynx:2026-12-30',
        title: 'main: Add flips (+1 more)',
        stage: 'done',
        repo: 'lynx',
        pill: { text: 'deployed', tone: 'plain' },
        link: 'https://github.com/hokita/lynx/commit/a2',
        date: '2026-12-30',
      }),
      expect.objectContaining({
        id: 'landing:lynx:2026-12-29',
        title: 'main: Add carves',
        stage: 'done',
        pill: { text: 'no deploy', tone: 'plain' },
      }),
    ])
  })

  it('leaves out squash merges of a pull request, which have their own card', () => {
    const { cards } = cardsOf(
      events({ commits: [commit('a1', '2026-12-30T03:00:00Z', 'Centre the game (#37)')] })
    )
    expect(cards).toEqual([])
  })

  it('leaves out days older than 7 days', () => {
    const { cards } = cardsOf(events({ commits: [commit('a1', '2026-12-23T03:00:00Z')] }))
    expect(cards).toEqual([])
  })

  it('puts a landing whose run is going or failed in Test and watches its repo', () => {
    const running = cardsOf(
      events({ commits: [commit('a1', '2026-12-31T05:59:00Z')], pending: ['a1'] })
    )
    const failed = cardsOf(
      events({ commits: [commit('a1', '2026-12-31T03:00:00Z')], failed: ['a1'] })
    )
    expect(running.cards[0]).toMatchObject({ stage: 'test', pill: { text: 'CI running' } })
    expect(running.watched).toEqual(['lynx'])
    expect(failed.cards[0]).toMatchObject({
      stage: 'test',
      pill: { text: 'CI failed', tone: 'bad' },
    })
  })

  it('waits for CI on a fresh landing GitHub has no run for, and calls an old one done', () => {
    const fresh = cardsOf(events({ commits: [commit('a1', '2026-12-31T05:55:00Z')] }))
    const old = cardsOf(events({ commits: [commit('a1', '2026-12-31T03:00:00Z')] }))
    expect(fresh.cards[0]).toMatchObject({ stage: 'test', pill: { text: 'waiting for CI' } })
    expect(fresh.watched).toEqual(['lynx'])
    expect(old.cards[0]).toMatchObject({ stage: 'done', pill: { text: 'no CI run' } })
    expect(old.watched).toEqual([])
  })
})
