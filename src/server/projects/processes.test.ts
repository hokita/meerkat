import { describe, expect, it } from 'vitest'
import { activityUnder, classify, parsePs } from './processes.js'

const CODEX =
  'node /Users/u/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs review --wait --base origin/main'

describe('classify', () => {
  it.each([
    [CODEX, 'codex'],
    ['codex review --base origin/main', 'codex'],
    ['/opt/homebrew/bin/codex review', 'codex'],
    ['npm test', 'checks'],
    ['npm run lint', 'checks'],
    ['npm run test:e2e', 'checks'],
    ['node /Users/u/.volta/tools/image/npm/11.0.0/bin/npm-cli.js run typecheck', 'checks'],
    ['node /w/node_modules/.bin/vitest run', 'checks'],
    ['node /w/node_modules/vitest/vitest.mjs run', 'checks'],
    ['node /w/node_modules/.bin/eslint .', 'checks'],
    ['node /w/node_modules/.bin/tsc -p tsconfig.json --noEmit', 'checks'],
    ['node /w/node_modules/.bin/prettier --check .', 'checks'],
    ['node /w/node_modules/.bin/playwright test -c e2e/playwright.config.ts', 'checks'],
    ['go test ./...', 'checks'],
    ['xcodebuild test -scheme App', 'checks'],
    ['python -m pytest', 'checks'],
  ])('%s is %s', (command, activity) => {
    expect(classify(command)).toBe(activity)
  })

  it.each([
    "/bin/zsh -c export CODEX_COMPANION_SESSION_ID='x' && npm test",
    '/bin/sh -c node codex-companion.mjs review',
    'node /w/node_modules/@playwright/mcp/cli.js',
    'npx @playwright/mcp@latest',
    'codex app-server',
    'npm install',
    'npm run dev',
    'node /w/node_modules/.bin/vite',
    'claude Task: run npm test and codex review',
    'caffeinate -i -t 300',
    '',
  ])('%s is nothing', (command) => {
    expect(classify(command)).toBeNull()
  })
})

describe('parsePs', () => {
  it('reads pid, parent and command, skipping malformed lines', () => {
    expect(parsePs('  10     1 claude Task\n  11    10 npm test\nnonsense\n')).toEqual([
      { pid: 10, ppid: 1, command: 'claude Task' },
      { pid: 11, ppid: 10, command: 'npm test' },
    ])
  })
})

describe('activityUnder', () => {
  const procs = parsePs(
    [
      '10 1 claude Task from the user: npm test',
      '11 10 /bin/zsh -c npm test',
      '12 11 npm test',
      '20 1 claude other',
      `21 20 /bin/zsh -c ${CODEX}`,
      `22 21 ${CODEX}`,
      '23 22 node /w/node_modules/.bin/vitest run',
      '30 1 claude idle',
      '31 30 caffeinate -i -t 300',
    ].join('\n')
  )

  it('finds checks under a worker', () => {
    expect(activityUnder(procs, 10)).toBe('checks')
  })

  it('prefers a Codex review over checks it starts', () => {
    expect(activityUnder(procs, 20)).toBe('codex')
  })

  it('finds nothing under an idle worker or an unknown pid', () => {
    expect(activityUnder(procs, 30)).toBeNull()
    expect(activityUnder(procs, 99)).toBeNull()
  })

  it('does not count the worker process itself', () => {
    expect(activityUnder(parsePs('40 1 npm test'), 40)).toBeNull()
  })
})
