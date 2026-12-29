import { afterEach, describe, expect, it } from 'vitest'
import { startFakeHc, type FakeHc } from '../../test-support/fake-hc.js'
import { createHcClient, type HcClient } from './hc/client.js'
import { HcProtocolError } from './hc/protocol.js'
import { sanitizeOutput } from './output.js'
import { extractProgress, questionOf, readProgress } from './progress.js'
import { recognize } from './prompt.js'
import { readFileSync } from 'node:fs'

const NBSP = '\u00a0'
const CLAUDE_SCREEN = [
  '⏺ I will check the parser first.',
  '',
  '⏺ Skill(superpowers:writing-plans)',
  `  ⎿ ${NBSP}Successfully loaded skill`,
  '',
  '⏺ Parser tests pass; moving on to the poller and its cadence tests.',
  '',
  '⏺ Reading the pane output via read-only agent.read',
  `  ⎿  $ printf '%s\\n' '{"id":"probe-1"}' | nc -U -w 3 "$SOCK"`,
  '',
  '· Flummoxing… (44s · ↓ 2.3k tokens)',
  '',
  '─'.repeat(80),
  `❯${NBSP}`,
  '─'.repeat(80),
  '  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← 1 agent',
].join('\n')

describe('extractProgress', () => {
  it('picks the last text block, skipping a described Bash call followed by ⎿', () => {
    expect(extractProgress(CLAUDE_SCREEN)).toBe(
      'Parser tests pass; moving on to the poller and its cadence tests.'
    )
  })

  it('skips Name( tool calls', () => {
    const calls = [
      'Bash(npm test)',
      'Agent(review)',
      'Read(src/a.ts)',
      'Update(src/a.ts)',
      'Write(docs/x.md)',
      'Skill(x)',
    ]
    for (const call of calls) {
      expect(extractProgress('⏺ Done with setup.\n\n⏺ ' + call)).toBe('Done with setup.')
      expect(extractProgress('⏺ Done with setup.\n\n⏺ ' + call + '\n  ⎿  ok')).toBe(
        'Done with setup.'
      )
    }
  })

  it('skips spaced and MCP tool-call heads but keeps parenthesised sentences', () => {
    expect(extractProgress('⏺ Done with setup.\n\n⏺ Web Search("meerkat")')).toBe(
      'Done with setup.'
    )
    expect(
      extractProgress('⏺ Done with setup.\n\n⏺ claude_ai_Gmail - search (MCP)(query: "x")')
    ).toBe('Done with setup.')
    expect(extractProgress('⏺ Task 2 is done (commits a..b).')).toBe(
      'Task 2 is done (commits a..b).'
    )
    expect(extractProgress('⏺ Audit: Go (1.24) passes.')).toBe('Audit: Go (1.24) passes.')
  })

  it('joins continuation lines of a block', () => {
    expect(
      extractProgress('⏺ First part of the\n  sentence continues\n  here.\n\n  Second paragraph.')
    ).toBe('First part of the sentence continues here.')
  })

  it('accepts NBSP after the marker', () => {
    expect(extractProgress(`⏺${NBSP}Working on it.`)).toBe('Working on it.')
  })

  it('returns null when every block is a tool call', () => {
    expect(extractProgress('⏺ Bash(ls)\n  ⎿  a\n⏺ Read(b)\n  ⎿  Read 3 lines')).toBeNull()
  })

  it('falls back to the last non-chrome line without ⏺ blocks', () => {
    const text =
      'building...\ncompiled 12 files\n\n' +
      '─'.repeat(40) +
      '\n❯ npm run dev\n  ⏵⏵ auto mode on (shift+tab to cycle)\n✻ Churned for 4s · done 20:39'
    expect(extractProgress(text)).toBe('compiled 12 files')
  })

  it('returns null for a fresh or cleared Claude screen', () => {
    const text = `❯${NBSP}/clear\n  ⎿ ${NBSP}(no content)\n\n${'─'.repeat(40)}\n❯${NBSP}\n${'─'.repeat(40)}\n  ? for shortcuts`
    expect(extractProgress(text)).toBeNull()
    expect(extractProgress('compiled\n  ⎿  noise')).toBe('compiled')
  })

  it('never returns prompt lines', () => {
    for (const text of ['❯ suggested command', `❯${NBSP}`, '❯', '╭────╮\n│ > hi │\n╰────╯']) {
      expect(extractProgress(text)).toBeNull()
    }
  })

  it('ignores spinner lines', () => {
    expect(extractProgress('step one\n✢ Thinking… (3s)\n⠋ Loading')).toBe('step one')
  })

  it('returns null for empty output', () => {
    expect(extractProgress('')).toBeNull()
    expect(extractProgress('\n\n  \n')).toBeNull()
  })

  it('caps long text at 280 characters', () => {
    const long = extractProgress('⏺ ' + 'a'.repeat(400))
    expect(long).toHaveLength(280)
    expect(long?.endsWith('…')).toBe(true)
    const emoji = extractProgress('⏺ ' + '😀'.repeat(300)) ?? ''
    expect(Array.from(emoji)).toHaveLength(280)
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
    expect(emoji.endsWith('…')).toBe(true)
  })

  it('keeps a list in the first paragraph', () => {
    expect(extractProgress('⏺ Done:\n  - parser\n  - poller')).toBe('Done: - parser - poller')
  })

  it('treats a bare marker as a block without text', () => {
    expect(extractProgress('⏺')).toBeNull()
    expect(extractProgress('npm output\n⏺')).toBeNull()
    expect(extractProgress('⏺ Done.\n\n⏺')).toBe('Done.')
  })

  it('skips the line fallback when only marker blocks count', () => {
    expect(extractProgress('plain line', { markerOnly: true })).toBeNull()
    expect(extractProgress('⏺ Done.\nEnter to select', { markerOnly: true })).toBe('Done.')
  })

  it.each(['permission-bash.txt', 'trust.txt'])('returns null for the %s dialog', (name) => {
    expect(extractProgress(sanitizeOutput(screen(name)).text)).toBeNull()
  })

  it('keeps an assistant sentence that starts with a key name', () => {
    expect(extractProgress('Enter to confirm the release, then tag it.')).toBe(
      'Enter to confirm the release, then tag it.'
    )
  })

  it('keeps the fallback under a working status bar', () => {
    expect(
      extractProgress(
        'npm test\nall 12 passed\n⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt'
      )
    ).toBe('all 12 passed')
  })

  it('treats Tab/Arrow keys footers as dialogs', () => {
    expect(
      extractProgress(
        'Which color?\n  1. Red\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel'
      )
    ).toBeNull()
  })
})

function screen(name: string): string {
  return readFileSync(new URL(`../../test-support/screens/${name}`, import.meta.url), 'utf8')
}

describe('questionOf', () => {
  it('names the tool and the question of a permission prompt', () => {
    const prompt = recognize(screen('permission-bash.txt'), 'blocked', 'claude-code')
    expect(questionOf(prompt)).toBe('Bash command: Do you want to proceed?')
  })

  it('puts the header before the question of a choice', () => {
    const prompt = recognize(screen('choice-single.txt'), 'blocked', 'claude-code')
    expect(questionOf(prompt)).toBe('Color: Which color should the note use?')
  })

  it('uses the question alone when a choice has no header', () => {
    expect(
      questionOf({
        kind: 'choice',
        header: null,
        question: 'Which branch?',
        options: [],
        freeTextOption: null,
      })
    ).toBe('Which branch?')
  })

  it('has no question for idle, unrecognized and empty prompts', () => {
    expect(questionOf({ kind: 'idle' })).toBeNull()
    expect(questionOf({ kind: 'unrecognized' })).toBeNull()
    expect(questionOf({ kind: 'none' })).toBeNull()
  })
})

describe('readProgress', () => {
  const fakes: FakeHc[] = []

  afterEach(async () => {
    for (const fake of fakes.splice(0)) await fake.stop()
  })

  async function startFake(reads: Record<string, string> = {}) {
    const fake = await startFakeHc({ terminals: [], reads })
    fakes.push(fake)
    return { fake, client: createHcClient({ socketPath: fake.socketPath }) }
  }

  it('sends terminal.read with 120 lines', async () => {
    const { fake, client } = await startFake({ t7: '⏺ Halfway there.' })
    expect((await readProgress(client, 't7', 'claude-code'))?.progress).toBe('Halfway there.')
    expect(fake.received).toEqual([
      { method: 'terminal.read', params: { terminal: 't7', lines: 120 } },
    ])
  })

  it('reads the latest sentence of a screen-only read', async () => {
    const { fake, client } = await startFake()
    fake.setRead('t7', '⏺ Waiting on your answer.', 'blocked')
    expect((await readProgress(client, 't7', 'claude-code'))?.progress).toBe(
      'Waiting on your answer.'
    )
  })

  it('returns null when a screen-only read has no ⏺ block', async () => {
    const { fake, client } = await startFake()
    fake.setRead(
      't7',
      [
        'Which color do you pick?',
        '❯ 1. Red',
        '  2. Blue',
        'Enter to select · ↑/↓ to navigate · Esc to cancel',
      ].join('\n'),
      'blocked'
    )
    expect((await readProgress(client, 't7', 'claude-code'))?.progress).toBeNull()
  })

  it('reads the question of a blocked permission screen', async () => {
    const { fake, client } = await startFake()
    fake.setRead('t7', screen('permission-bash.txt'), 'blocked')
    expect(await readProgress(client, 't7', 'claude-code')).toMatchObject({
      question: 'Bash command: Do you want to proceed?',
    })
  })

  it('has no question for a screen without a dialog or from another agent', async () => {
    const { fake, client } = await startFake({ t7: '⏺ Halfway there.' })
    expect(await readProgress(client, 't7', 'claude-code')).toEqual({
      progress: 'Halfway there.',
      question: null,
    })
    fake.setRead('t8', screen('permission-bash.txt'), 'blocked')
    expect((await readProgress(client, 't8', 'codex'))?.question).toBeNull()
  })

  it('keeps the line fallback for complete reads', async () => {
    const { client } = await startFake({ t7: 'npm test\nall 12 passed' })
    expect((await readProgress(client, 't7', 'claude-code'))?.progress).toBe('all 12 passed')
  })

  it('throws on errors', async () => {
    const client: HcClient = {
      request() {
        return Promise.reject(new HcProtocolError('internal', 'x'))
      },
      subscribe() {
        throw new Error('unused')
      },
    }
    await expect(readProgress(client, 't7', 'claude-code')).rejects.toMatchObject({
      kind: 'internal',
    })
  })

  it('returns null for a terminal that is gone', async () => {
    const { client } = await startFake()
    expect(await readProgress(client, 't9', 'claude-code')).toBeNull()
  })
})
