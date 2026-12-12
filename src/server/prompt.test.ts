import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sanitizeOutput } from './output.js'
import { recognize } from './prompt.js'

const NBSP = ' '

function raw(name: string): string {
  return readFileSync(new URL(`../../test-support/screens/${name}`, import.meta.url), 'utf8')
}

function screen(name: string): string {
  return sanitizeOutput(raw(name)).text
}

function edit(text: string, from: string, to: string): string {
  const at = text.lastIndexOf(from)
  expect(at).toBeGreaterThanOrEqual(0)
  return text.slice(0, at) + to + text.slice(at + from.length)
}

function lines(text: string): string[] {
  return text.split('\n')
}

function dropLine(text: string, predicate: (line: string) => boolean): string {
  const all = lines(text)
  const index = all.findIndex(predicate)
  expect(index).toBeGreaterThanOrEqual(0)
  all.splice(index, 1)
  return all.join('\n')
}

const isRule = (line: string) => /^─{3,}$/.test(line.trimEnd())

const BASH_TIP =
  ' Tip: auto mode handles these prompts for you — choose "switch to auto mode" below'

describe('recognize: permission prompts', () => {
  it('reads the Bash permission fixture', () => {
    const prompt = recognize(screen('permission-bash.txt'), 'blocked', 'claude-code')
    expect(prompt.kind).toBe('permission')
    if (prompt.kind !== 'permission') return
    expect(prompt.tool).toBe('Bash command')
    expect(prompt.question).toBe('Do you want to proceed?')
    const requestLines = lines(prompt.request)
    expect(requestLines).toHaveLength(5)
    expect(requestLines[0]).toBe(BASH_TIP)
    expect(requestLines[1]).toBe(' Create empty file made-by-bash.txt')
    expect(requestLines[2]).toMatch(/^╌{40,}$/)
    expect(requestLines[3]).toBe(' touch made-by-bash.txt')
    expect(requestLines[4]).toMatch(/^╌{40,}$/)
    expect(prompt.options).toEqual([
      { n: 1, label: 'Yes', description: null, approving: true },
      {
        n: 2,
        label: 'Yes, and always allow access to /tmp/scratch from this project',
        description: null,
        approving: true,
      },
      {
        n: 3,
        label: 'Yes, and switch to auto mode · auto mode handles these prompts for you',
        description: null,
        approving: true,
      },
      { n: 4, label: 'No', description: null, approving: false },
    ])
  })

  it('reads the file-create permission fixture', () => {
    const prompt = recognize(screen('permission-edit.txt'), 'blocked', 'claude-code')
    expect(prompt.kind).toBe('permission')
    if (prompt.kind !== 'permission') return
    expect(prompt.tool).toBe('Create file')
    expect(prompt.question).toBe('Do you want to create notes.txt?')
    const requestLines = lines(prompt.request)
    expect(requestLines).toHaveLength(4)
    expect(requestLines[0]).toBe(' notes.txt')
    expect(requestLines[1]).toMatch(/^╌{40,}$/)
    expect(requestLines[2]).toBe('  1 hi')
    expect(requestLines[3]).toMatch(/^╌{40,}$/)
    expect(prompt.options.map((o) => [o.n, o.approving])).toEqual([
      [1, true],
      [2, true],
      [3, false],
    ])
    expect(prompt.options[1]?.label).toBe(
      'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)'
    )
  })

  it('treats a label it does not know as approving', () => {
    const text = edit(screen('permission-bash.txt'), '4. No', '4. Maybe later')
    const prompt = recognize(text, 'blocked', 'claude-code')
    expect(prompt.kind).toBe('permission')
    if (prompt.kind !== 'permission') return
    expect(prompt.options[3]).toEqual({
      n: 4,
      label: 'Maybe later',
      description: null,
      approving: true,
    })
  })

  it('only treats the word No as not approving', () => {
    const text = edit(screen('permission-bash.txt'), '4. No', '4. Nowhere near')
    const prompt = recognize(text, 'blocked', 'claude-code')
    expect(prompt.kind).toBe('permission')
    if (prompt.kind !== 'permission') return
    expect(prompt.options[3]?.approving).toBe(true)
  })

  it('is unrecognized for a bare Esc to cancel footer', () => {
    const text = edit(
      screen('permission-bash.txt'),
      'Esc to cancel · Tab to amend',
      'Esc to cancel'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('accepts the observed footer in any case and spacing', () => {
    const text = edit(
      screen('permission-bash.txt'),
      'Esc to cancel · Tab to amend',
      'esc  to cancel ·  TAB to amend'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('permission')
  })

  it('keeps a numbered line inside the request as request text, not an option', () => {
    const text = edit(
      screen('permission-bash.txt'),
      ' touch made-by-bash.txt',
      ' touch made-by-bash.txt\n 1. foo'
    )
    const prompt = recognize(text, 'blocked', 'claude-code')
    expect(prompt.kind).toBe('permission')
    if (prompt.kind !== 'permission') return
    expect(prompt.request).toContain('\n 1. foo\n')
    expect(prompt.options.map((o) => o.label)).toEqual([
      'Yes',
      'Yes, and always allow access to /tmp/scratch from this project',
      'Yes, and switch to auto mode · auto mode handles these prompts for you',
      'No',
    ])
  })

  it('is unrecognized when numbering has a gap', () => {
    const text = edit(screen('permission-bash.txt'), '3. Yes, and switch', '5. Yes, and switch')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when numbering does not start at 1', () => {
    let text = screen('permission-edit.txt')
    text = edit(text, '❯ 1. Yes', '❯ 2. Yes')
    text = edit(text, '2. Yes, and switch', '3. Yes, and switch')
    text = edit(text, '3. No', '4. No')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized with two ❯ markers', () => {
    const text = edit(screen('permission-bash.txt'), '   4. No', ' ❯ 4. No')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized with no ❯ marker', () => {
    const text = edit(screen('permission-bash.txt'), ' ❯ 1. Yes', '   1. Yes')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized with ten options', () => {
    const extra = Array.from({ length: 6 }, (_, i) => `   ${i + 5}. Yes again ${i}`).join('\n')
    const text = edit(screen('permission-bash.txt'), '   4. No', `   4. No\n${extra}`)
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the footer is missing', () => {
    const text = dropLine(screen('permission-bash.txt'), (l) => l.includes('Esc to cancel'))
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the footer is different', () => {
    const text = edit(screen('permission-bash.txt'), 'Esc to cancel · Tab to amend', 'Esc to quit')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when text follows the footer', () => {
    const text = edit(
      screen('permission-bash.txt'),
      'Esc to cancel · Tab to amend',
      'Esc to cancel · Tab to amend\n something else'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the rule line above the request is missing', () => {
    const text = dropLine(screen('permission-bash.txt'), isRule)
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when a long request starts above the read window', () => {
    const all = lines(screen('permission-bash.txt'))
    const touch = all.findIndex((l) => l === ' touch made-by-bash.txt')
    const text = all.slice(touch).join('\n')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the request is empty', () => {
    const all = lines(screen('permission-bash.txt'))
    const rule = all.findLastIndex(isRule)
    const question = all.findIndex((l) => l.includes('Do you want to proceed?'))
    const titleOnly = [...all.slice(0, rule + 1), ' Bash command', ...all.slice(question)]
    expect(recognize(titleOnly.join('\n'), 'blocked', 'claude-code').kind).toBe('unrecognized')
    const nothing = [...all.slice(0, rule + 1), ...all.slice(question)]
    expect(recognize(nothing.join('\n'), 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the question line is not a Do you want to question', () => {
    const text = edit(screen('permission-bash.txt'), 'Do you want to proceed?', 'Proceed?')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when a blank line separates the question from the options', () => {
    const text = edit(
      screen('permission-bash.txt'),
      'Do you want to proceed?',
      'Do you want to proceed?\n'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the screen is a permission prompt but the status is idle', () => {
    expect(recognize(screen('permission-bash.txt'), 'idle', 'claude-code').kind).toBe(
      'unrecognized'
    )
  })

  it('is unrecognized for the folder trust dialog', () => {
    expect(recognize(screen('trust.txt'), 'blocked', 'claude-code').kind).toBe('unrecognized')
  })
})

describe('recognize: choice lists', () => {
  it('reads the single-question choice fixture', () => {
    expect(recognize(screen('choice-single.txt'), 'blocked', 'claude-code')).toEqual({
      kind: 'choice',
      header: 'Color',
      question: 'Which color should the note use?',
      options: [
        { n: 1, label: 'Red', description: 'A warm color', approving: false },
        { n: 2, label: 'Blue', description: 'A cool color', approving: false },
        { n: 3, label: 'Type something.', description: null, approving: false },
        { n: 4, label: 'Chat about this', description: null, approving: false },
      ],
      freeTextOption: 3,
    })
  })

  it('reads a choice with no header line', () => {
    const text = dropLine(screen('choice-single.txt'), (l) => l.trim() === '☐ Color')
    const prompt = recognize(text, 'blocked', 'claude-code')
    expect(prompt.kind).toBe('choice')
    if (prompt.kind !== 'choice') return
    expect(prompt.header).toBeNull()
  })

  it('gives no free-text option when there is no Type something. option', () => {
    let text = screen('choice-single.txt')
    text = edit(text, '3. Type something.', '3. Green')
    const prompt = recognize(text, 'blocked', 'claude-code')
    expect(prompt.kind).toBe('choice')
    if (prompt.kind !== 'choice') return
    expect(prompt.freeTextOption).toBeNull()
  })

  it('is unrecognized for a multi-select list', () => {
    expect(recognize(screen('choice-multiselect.txt'), 'blocked', 'claude-code').kind).toBe(
      'unrecognized'
    )
  })

  it('is unrecognized for a multi-select list even without its tab strip', () => {
    const text = edit(screen('choice-multiselect.txt'), '←  ☐ Toppings  ✔ Submit  →', ' ☐ Toppings')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized for a Submit line even without checkboxes or a tab strip', () => {
    let text = edit(screen('choice-multiselect.txt'), '←  ☐ Toppings  ✔ Submit  →', ' ☐ Toppings')
    for (const label of ['Cheese', 'Olives', 'Type something']) {
      text = edit(text, `[ ] ${label}`, label)
    }
    expect(text).toContain('     Submit')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized for a tabbed form', () => {
    expect(recognize(screen('choice-tabbed.txt'), 'blocked', 'claude-code').kind).toBe(
      'unrecognized'
    )
  })

  it('is unrecognized for a tab strip even with the single-question footer', () => {
    const text = edit(
      screen('choice-tabbed.txt'),
      'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
      'Enter to select · ↑/↓ to navigate · Esc to cancel'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the type-your-own field is focused or filled', () => {
    expect(recognize(screen('choice-type-focused.txt'), 'blocked', 'claude-code').kind).toBe(
      'unrecognized'
    )
    expect(recognize(screen('choice-type-filled.txt'), 'blocked', 'claude-code').kind).toBe(
      'unrecognized'
    )
  })

  it('is unrecognized when something besides Chat about this sits below the inner rule', () => {
    const text = edit(
      screen('choice-single.txt'),
      '  4. Chat about this',
      '  4. Chat about this\nhi'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when Type something. is not just before Chat about this', () => {
    let text = screen('choice-single.txt')
    text = edit(text, '2. Blue', '2. Type something.')
    text = edit(text, '3. Type something.', '3. Blue')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when an option has a checkbox', () => {
    const text = edit(screen('choice-single.txt'), '1. Red', '1. [x] Red')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the question does not end in ?', () => {
    const text = edit(
      screen('choice-single.txt'),
      'Which color should the note use?',
      'Pick a color'
    )
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when extra text sits above the question', () => {
    const text = edit(screen('choice-single.txt'), ' ☐ Color', ' ☐ Color\nSomething else')
    expect(recognize(text, 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the inner rule has no outer rule above it', () => {
    const all = lines(screen('choice-single.txt'))
    const onlyFromInner = all.slice(all.findLastIndex(isRule))
    expect(recognize(onlyFromInner.join('\n'), 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the choice screen is read while idle', () => {
    expect(recognize(screen('choice-single.txt'), 'idle', 'claude-code').kind).toBe('unrecognized')
  })
})

describe('recognize: idle prompt box', () => {
  it('reads an empty prompt box as idle', () => {
    expect(recognize(screen('idle-empty.txt'), 'idle', 'claude-code')).toEqual({ kind: 'idle' })
    expect(recognize(screen('idle-empty.txt'), 'done', 'claude-code')).toEqual({ kind: 'idle' })
  })

  it('is unrecognized for an empty box while blocked', () => {
    expect(recognize(screen('idle-empty.txt'), 'blocked', 'claude-code').kind).toBe('unrecognized')
  })

  it('reads a prose numbered list above an empty box as idle, never a choice', () => {
    expect(recognize(screen('prose-list-idle.txt'), 'idle', 'claude-code')).toEqual({
      kind: 'idle',
    })
  })

  it('is unrecognized for a prose numbered list while blocked', () => {
    expect(recognize(screen('prose-list-idle.txt'), 'blocked', 'claude-code').kind).toBe(
      'unrecognized'
    )
  })

  it('is unrecognized for any text in the box, since a draft cannot be told from a suggestion', () => {
    for (const name of ['idle-draft.txt', 'idle-placeholder.txt', 'idle-suggestion.txt']) {
      expect(recognize(screen(name), 'idle', 'claude-code').kind).toBe('unrecognized')
    }
  })

  it('is unrecognized when the box has more than one line', () => {
    const all = lines(screen('idle-empty.txt'))
    const box = all.findLastIndex((l) => l === '❯')
    all.splice(box + 1, 0, '  more')
    const text = all.join('\n')
    expect(recognize(text, 'idle', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when the session is still interrupting', () => {
    const text = edit(
      screen('idle-empty.txt'),
      '⏸ manual mode on · ? for shortcuts',
      '⏸ manual mode on · esc to interrupt'
    )
    expect(recognize(text, 'idle', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when an active spinner sits above the box', () => {
    const all = lines(screen('idle-empty.txt'))
    const rules = all.flatMap((l, i) => (isRule(l) ? [i] : []))
    all.splice(rules[rules.length - 2] ?? 0, 0, '· Flummoxing… (44s · ↓ 2.3k tokens)', '')
    expect(recognize(all.join('\n'), 'idle', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized when only one rule is on screen', () => {
    const text = dropLine(screen('idle-empty.txt'), isRule)
    expect(recognize(text, 'idle', 'claude-code').kind).toBe('unrecognized')
  })
})

describe('recognize: status and agent', () => {
  it('gives none while working, whatever the screen', () => {
    for (const name of ['permission-bash.txt', 'choice-single.txt', 'idle-empty.txt']) {
      expect(recognize(screen(name), 'working', 'claude-code')).toEqual({ kind: 'none' })
      expect(recognize(screen(name), 'working', 'codex')).toEqual({ kind: 'none' })
    }
  })

  it('is unrecognized for another agent, including the old Herdr name', () => {
    expect(recognize(screen('permission-bash.txt'), 'blocked', 'claude').kind).toBe('unrecognized')
    expect(recognize(screen('permission-bash.txt'), 'blocked', 'codex').kind).toBe('unrecognized')
    expect(recognize(screen('idle-empty.txt'), 'idle', 'codex').kind).toBe('unrecognized')
    expect(recognize(screen('permission-bash.txt'), 'blocked', null).kind).toBe('unrecognized')
  })

  it('is unrecognized for an error or unknown status', () => {
    expect(recognize(screen('permission-bash.txt'), 'error', 'claude-code').kind).toBe(
      'unrecognized'
    )
    expect(recognize(screen('permission-bash.txt'), 'unknown', 'claude-code').kind).toBe(
      'unrecognized'
    )
    expect(recognize(screen('idle-empty.txt'), 'unknown', 'claude-code').kind).toBe('unrecognized')
  })

  it('is unrecognized for an empty screen', () => {
    expect(recognize('', 'blocked', 'claude-code').kind).toBe('unrecognized')
    expect(recognize('', 'idle', 'claude-code').kind).toBe('unrecognized')
  })
})
