# meerkat Slop Fixes Implementation Plan

Status: Approved 2026-12-29: core PRs, decisions as recommended; optional not approved

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the findings of the 2026-12-29 slop audit of `origin/main` `0045bbb` in 11 small PRs, plus 2 optional behaviour-changing PRs that are not approved by default.

**Architecture:** Each PR is independent and keeps every check green. The server changes one function (`extractProgress`) and splits `createSupervisor` with no behaviour change. The web app gains boundary parsers for its three inputs (board event, connection event, output body), small honesty fixes in the list and pane, and shared reply-text rules.

**Tech Stack:** Node 26.15.0, TypeScript 6, React 19, Vite 8, Vitest 5 with Testing Library, Playwright 1.65 against the fake herdr-core (`test-support/fake-hc.ts`), ESLint 10 with typescript-eslint 8.

**Spec:** the slop audit of 2026-12-29 (finding ids U1–U11, C1–C9, D1–D6; kept outside the repo).

## Global Constraints

- One PR per section below, in the listed order unless the dependency table allows otherwise. Each PR passes `npm run check:node-pins`, `! git ls-files -ci --exclude-standard | grep .`, `npm run lint`, `npm run lint:unused`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`.
- Red/green TDD for every behaviour change. No code comments, no lint suppression, no type escapes (user CLAUDE.md; unslop-code).
- UI PRs follow unslop-ui. Re-screenshot each changed screen on the fake core at 1280×800 and 390×844, light and dark, and compare against the as-is shots. Nothing else may change.
- Kept decisions: font sizes 12/14/16 (#19), `--radius` plus `--radius-full` (#26), near-black primary and blue only for focus (#18), stale rows readable with a dashed border (#17), request shown once in the output (#24, D6), group badges (D10), empty groups say `Nothing here` (#21).
- Security promises in `README.md` "Promises" stay true: input only through the reply endpoint after a re-read, and the allow-list is unchanged.
- Screens and tests use fixture sessions on the fake core only. Never the real core.
- PR 1 adds this plan. PR 9c, the last PR, deletes it (unslop-code rule 7).

## Review Focus

1. **A working session's status bar** (`⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt`) must not count as a dialog footer, or working sessions would lose their line-fallback progress. Pinned in Task 2.1.
2. **An assistant sentence that starts with a key name** ("Enter to confirm the release, then tag it.") must stay progress. Pinned in Task 2.1.
3. **Version skew:** a tab with the old bundle receiving a new board shape, or the reverse, must keep the last good board, not crash. Pinned in Task 3.1.
4. **Output with deliberate blank lines** (two blank lines in a diff) must keep them. Only runs of three or more collapse. Pinned in Task 4.4.
5. **An address opened before its session exists** (`?s=t12`, then t12 appears) must switch the heading from `t12` to the session's name and show Refresh. Pinned in Task 4.2.

---

## PR 1: README and docs match the shipped UI (D1–D6) · S

**Files:** Modify `README.md:1-48`. Delete `docs/superpowers/plans/2026-12-28-meerkat-triage-redesign.md`. Modify the first lines of the four files in `docs/superpowers/specs/`.

- [ ] **Step 1:** Rewrite `README.md:3-6` and `:21-24` from these facts, verified in code:
  - Sessions show in one list grouped as Waiting for you, Done, Working, Idle (`SessionList.tsx:21-26`).
  - A row shows name (or `(unnamed)`), title, the waiting question, an `error` pill, and age (`SessionRow.tsx`).
  - Selecting a row opens its pane with address, place, repo, latest update and last reply (`SessionMeta.tsx`). The selection is kept in `?s=<address>` (`selection.ts`).
  - At 900 px and wider the list and pane sit side by side, and the oldest waiting session opens on its own (`Inbox.tsx:8`, `selection.ts:19`). Narrower, the pane replaces the list and `All sessions` or Escape goes back.
  - Stale rows keep opening while Herdr is unreachable, so the last output stays readable (#17).
- [ ] **Step 2:** Replace "drawer" with "pane" at `README.md:33` and "The card shows" with "The pane header shows" at `:43`.
- [ ] **Step 3:** Delete the 2026-12-28 plan. All of its steps shipped in #27–#30.
- [ ] **Step 4:** Under each spec's title add one line naming the PRs that implemented it. Add "Layout superseded by #27–#30" where the spec describes cards, columns or the drawer. Don't edit the spec bodies.
- [ ] **Step 5:** Run `npm run format:check`. Expected: PASS. Commit `Describe the list-and-pane layout in the README`.

**Acceptance:** `rg -n -i 'column|drawer|\bcard' README.md` finds nothing. Every fact in steps 1–2 cites a file that exists on the PR branch.

## PR 2: The latest-update line ignores dialog key hints (U1) · M

**Files:** Modify `src/server/progress.ts:13-16, 93`. Test `src/server/progress.test.ts`.

**Decision:** while a Claude dialog's key-hint footer is on screen, use only `⏺` blocks. The line fallback stays for complete reads without a dialog, as `progress.test.ts:231` pins. The supervisor already keeps the previous progress when the result is `null` (`supervisor.ts:105`).

### Task 2.1: dialog footers switch off the line fallback

- [ ] **Step 1: Write failing tests** in `progress.test.ts`, `describe('extractProgress')`:

```ts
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
    extractProgress('npm test\nall 12 passed\n⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt')
  ).toBe('all 12 passed')
})
it('treats Tab/Arrow keys footers as dialogs', () => {
  expect(
    extractProgress('Which color?\n  1. Red\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel')
  ).toBeNull()
})
```

- [ ] **Step 2:** Run `npx vitest run src/server/progress.test.ts`. Expected: the two dialog cases and the Tab/Arrow case FAIL (today they return `"Esc to cancel · Tab to amend"`, `"Enter to confirm · Esc to cancel"` and the footer line itself).
- [ ] **Step 3:** In `progress.ts`, add `KEY_HINT_FOOTER: RegExp` matching a whole line of `<key> to <lowercase words>` parts joined by ` · `, where key is one of `Esc`, `Enter`, `Tab/Arrow keys`, `Tab`, `Space`, `ctrl+<x>`, `shift+<x>`, `↑/↓`, `←/→`. Add `showsDialog(lines: readonly string[]): boolean`. Change line 93 to `if (opts.markerOnly === true || showsDialog(lines)) return null`. A prototype of exactly this passed all 531 server tests.
- [ ] **Step 4:** Run `npx vitest run src/server`. Expected: PASS.
- [ ] **Step 5:** Commit `Ignore dialog key hints in a session's latest update`.

**Acceptance:** the pane for `api-retry` on the fake core shows no update line (as-is `light-desktop-03`, to-be `tobe-pr2-permission`). `idle-placeholder.txt` still returns its status bar; that gap is out of scope.

## PR 3: Parse the board, connection and output at the boundary (C1) · M

**Files:** Create `src/web/parse.ts` and `src/web/parse.test.ts`. Modify `src/web/useMeerkatStream.ts:16-22, 51-58`, `src/web/SessionPane.tsx:64-73` and `src/web/replyApi.ts:62-93` (move `parsePrompt` and its helpers into `parse.ts`).

**Interfaces (produces):**
- `parseBoardView(value: unknown): BoardView | null`
- `parseConnection(value: unknown): HerdrConnection | null`
- `parseOutput(value: unknown): OutputBody | null`, where `interface OutputBody { text: string; truncated: boolean; prompt: Prompt }`. A missing or invalid prompt becomes `{ kind: 'none' }`, as today.
- `parsePrompt(value: unknown): Prompt | null`, moved unchanged in behaviour. `isWellFormed` becomes the type predicate `isPrompt(value: Record<string, unknown>): value is Prompt`, so no cast remains.

### Task 3.1: parsers

- [ ] **Step 1: Write failing tests** in `parse.test.ts`:
  - a valid board built from `card()` in `sessionPaneTestData.ts` round-trips;
  - a board missing `idle`, or holding a card whose `since` is a string, returns `null`;
  - a card with an extra unknown field still parses, so a later server field doesn't freeze the list;
  - `parseConnection({ herdr: 'connected' })` returns `'connected'`, and `{ herdr: 'online' }` returns `null`;
  - `parseOutput({ text: 'x', truncated: false })` returns prompt `{ kind: 'none' }`, and `{ text: 1 }` returns `null`;
  - the existing `parsePrompt` cases move here from `replyApi.test.ts`.
- [ ] **Step 2:** Run `npx vitest run src/web/parse.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `parse.ts`. Check every `Card` field named in `src/shared/types.ts:17-31`.
- [ ] **Step 4:** Add to `useMeerkatStream.test.tsx`: `keeps the last board when a malformed board arrives` (send a valid board, then `{ waiting: 'x' }`, and expect the first board). Expect FAIL, then switch `useMeerkatStream.ts:53, 56` to the parsers and expect PASS.
- [ ] **Step 5:** Add to `SessionPane.test.tsx`: `shows the load error for a malformed output body` (body `{ text: 1 }` shows `Could not load output. Refresh to try again.`). Expect FAIL, then use `parseOutput` in `loadOutput` and expect PASS.
- [ ] **Step 6:** Run `rg -n 'as BoardView|as \{ herdr|as unknown as Prompt|as \{ text' src/web`. Expected: no output. Run all checks. Commit `Parse stream and output payloads before using them`.

## PR 4: List and pane honesty fixes (U2–U6, U9) · S

**Files:** `src/web/SessionRow.tsx:19`, `src/web/list.css:74, 112`, `src/web/SessionPane.tsx:131, 157, 182-184`, `src/web/ReplyPanel.tsx:128-161, 272-276`, `src/web/ReplyControls.tsx:198`, `src/web/reply.css` (end), plus the tests named below. Every change was prototyped; to-be screenshots are in the HTML plan.

### Task 4.1: stale rows stop claiming to be disabled (U2)
- [ ] Change `SessionList.test.tsx:184` to `marks rows data-stale when stale and leaves them enabled` (`data-stale="true"`, no `aria-disabled`, click still calls `onOpen`). Change `e2e/board.spec.ts:361` to `toHaveAttribute('data-stale', 'true')`. Run: FAIL.
- [ ] Rename the attribute in `SessionRow.tsx:19` and the selector in `list.css:74`. Run: PASS. The screen is visually identical (`asis-u2-stale` and `tobe-u2-stale`).

### Task 4.2: an unknown address is headed by the address (U3)
- [ ] Add to `SessionPane.test.tsx`: `heads an unknown address with the address and offers no Refresh` (heading `t99`, no Refresh button), and `switches to the session name when the address appears` (rerender with a card named `late-one`: the heading is `late-one` and Refresh is present). Run: FAIL.
- [ ] Change `SessionPane.tsx:131` to `const name = unknown ? address : (lastCard?.name ?? '(unnamed)')` and render Refresh only when `!unknown`. Run: PASS.

### Task 4.3: one record of a sent reply (U4)
- [ ] Add to `ReplyPanel.test.tsx`: `announces Sent to screen readers without a visible notice` (`getByRole('status')` has text `Sent` and class `visually-hidden`). Change the e2e checks at `reply.spec.ts:63, 84, 226, 239, 256, 265, 457` from `getByText('Sent')).toBeVisible()` to `getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(1)`. Run: FAIL.
- [ ] Add `announcement` state to `ReplyPanel`: set it to `'Sent'` on a sent result, clear it in `submit`, and render it as `<p className="visually-hidden" role="status">`. The visible `notice` stays for errors and `unsure`. Run: PASS.

### Task 4.4: blank terminal rows collapse (U6)
- [ ] Create `src/web/output.ts` with `displayOutput(text: string): string`, which replaces each run of three or more blank lines with one blank line. Test it in `src/web/output.test.ts`: `keeps two blank lines`, `collapses five blank lines to one`, `keeps trailing prompt lines`. Run: FAIL, then implement and run: PASS.
- [ ] Use `displayOutput` at `SessionPane.tsx:157`. Fingerprints and prompt parsing stay server-side on the raw text.

### Task 4.5: visible skeleton and no ⌘ hint on narrow screens (U5, U9)
- [ ] `list.css:112`: `.row-skeleton` background becomes `var(--idle-bg)` (1.23:1 light and 1.27:1 dark against the surface, up from 1.08:1 and 1.12:1).
- [ ] `ReplyControls.tsx:198`: add the class `reply-shortcut`. Append `@media (max-width: 899px) { .reply-shortcut { display: none; } }` to `reply.css`.
- [ ] Re-run the screenshot harness (light/dark, desktop/phone) and attach the pairs to the PR. Run all checks. Commit each task separately.

## PR 5: One copy of shared rules (C3) · M

**Files:**
- Create `src/shared/reply-text.ts` and `src/shared/guards.ts`, with tests in `src/server/reply-text.test.ts` (shared tests run under the server project).
- Modify `src/server/reply-request.ts:3-29`, `src/web/replyApi.ts:19-45`, `src/web/parse.ts`, `src/server/hc/protocol.ts:50`, `test-support/fake-hc.ts:8, 91`, `e2e/reply.spec.ts:19`, `src/web/Inbox.tsx:34-36` and `src/web/SessionList.tsx:82-84`.

**Interfaces (produces):**
- `MAX_REPLY_CHARS = 4000`
- `type ReplyTextProblem = 'empty' | 'too_long' | 'line_break' | 'control'`
- `replyTextProblem(text: string, newlines: boolean): ReplyTextProblem | null`
- `isRecord(value: unknown): value is Record<string, unknown>`
- `isEmptyBoard(board: BoardView): boolean`, exported from `SessionList.tsx`

- [ ] Write the tests first: one case per problem plus a valid text, both with and without newlines. Use the values from `reply-request.ts:5-7`. Run: FAIL.
- [ ] Implement. The server's `validText` returns `null` when there is a problem. The web's `checkReplyText` maps each problem to today's copy (`'Type something first'`, `'Keep it to 4000 characters or fewer'`, `"Line breaks can't be sent here"`, `'Remove control characters'`).
- [ ] Import `REPLY_METHODS` from `src/server/hc/allowlist.ts` in `fake-hc.ts` and `reply.spec.ts`. Use `isRecord` in all four places and `isEmptyBoard` in `Inbox.tsx`.
- [ ] Run `rg -n 'CONTROL_EXCEPT_NEWLINE = |terminal.send.*terminal.keys|function isObject|function isRecord' src test-support e2e`. Expected: one hit each, in the shared or allowlist file. Run all checks. Commit.

## PR 6: Names match the list, dead tokens removed (C8, C9) · S

- [ ] Rename `Column` to `Group` (`src/shared/types.ts:3`) and `columnOf` to `groupOf` (`src/server/board.ts:13`, plus its tests). Rename the e2e helper `column()` to `group()` (`e2e/board.spec.ts:6`), including the tests "shows sessions in columns" and "column headings are in sentence case", which become "shows sessions in groups" and "group headings…".
- [ ] Delete `--working-bg` and `--working-fg` (`src/web/styles.css:11-12, 31-32`).
- [ ] Run `rg -n -i 'column' src e2e --type ts`. Expected: only `prompt-blocks.ts` (terminal columns, unrelated). Run all checks. Commit.

## PR 7: Lint blocks non-null and double casts (C2, C4) · M

**Depends on:** PR 3, which removes the production `as unknown as`.

Changed during work (2026-12-29, approved option A): `ReplySender.keys` takes `readonly string[]` instead of `readonly ReplyKey[]`, because the sender already checks each key at runtime (`reply-sender.ts:39-40`). The sender test passes `['ctrl+c']` with no cast, so the sender's own guard stays tested. Sending the key through the request parser would have tested only `parseReplyRequest`, which `reply-request.test.ts` already covers.

- [ ] Add to `eslint.config.js` for all TS files: `'@typescript-eslint/no-non-null-assertion': 'error'`, and `'no-restricted-syntax': ['error', { selector: "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']", message: 'Parse unknown values instead of double-casting' }]`. Run `npm run lint`. Expected: FAIL at the 37 `pending[i]!` sites in `progress-poller.test.ts`, at `useMeerkatStream.test.tsx:51` and at `reply-sender.test.ts:48`.
- [ ] Fix the sites:
  - add `function nth<T>(items: T[], index: number): T` to `progress-poller.test.ts`; it throws on a missing item;
  - give the stub `EventSource` the full interface, including `readyState`, `close`, the event-listener methods and `CONNECTING`/`OPEN`/`CLOSED`;
  - send the bad key through `JSON.parse('["ctrl+c"]')`, typed `unknown`, into the public request parser.
- [ ] Run all checks. Commit.

## PR 8: Fewer real sleeps in server tests (C7) · S

Changed during work: supervisor sleeps kept, the fake-timer version hid a debounce regression (mutation check 3/3). With the debounce guard in `scheduleList` removed, the real-sleep test "collapses a burst of topology events into one list" failed 3/3 and the fake-timer version passed 3/3, because its assertions read `fake.received`, which fills only after real socket I/O. Option A, chosen 2026-12-29.

- [ ] Keep the six quiet-period sleeps at `supervisor.test.ts:261, 343, 552, 647, 684, 707`.
- [ ] Replace the sleep at `reply.test.ts:454` with an `onGateReached` signal from the stub read. Mutation check: with `withLock` running tasks at once, the test must fail.
- [ ] Replace the hand-rolled `waitFor` at `http.test.ts:246-252` with `vi.waitFor`.
- [ ] Run `npx vitest run src/server` five times. Expected: PASS every time. Run `rg -n "setTimeout\(resolve, [1-9]" src/server`; expected: only the six supervisor hits. Commit.

## PR 9a: Split the supervisor (C5) · L

**Depends on:** nothing. PR 8 no longer touches `supervisor.test.ts` (option A), so 9a starts from `origin/main`.

Changed during work (2026-12-29, approved): `onStatus` returns `IsKnownAddress` (`boolean`, true when the board has the address). On false the session schedules a list, and only known statuses are buffered during a list, as before. The plan's `void` return and "buffer every status" could not express the re-list for a new address. The timers and wake-up signal moved to `src/server/hc-session-timers.ts` (`createSessionTimers`, `createWaker`) to bring `createHcSession` under 150 lines. `supervisor.test.ts` stays unchanged as proof of the same behaviour, so the connection tests were not moved; `hc-session.test.ts` adds direct tests instead.

**Interfaces (produces):** `src/server/hc-session.ts` exports
- `interface ReceivedStatus { address: string; status: AgentStatus; statusMs: number | null; receivedAt: number }` (moved from `supervisor.ts:55`)
- `interface HcSessionOptions { client: HcClient; now: () => number; debounceMs: number; reconcileMs: number; silenceMs: number; backoffInitialMs: number; backoffMaxMs: number; log: (message: string) => void; onSnapshot(agents: readonly HcAgent[], received: readonly ReceivedStatus[]): void; onStatus(status: ReceivedStatus): IsKnownAddress; onTitle(address: string, title: string | null): void; onOutage(): void }`
- `createHcSession(options: HcSessionOptions): { start(): void; stop(): Promise<void> }`

`hc-session.ts` takes `signal`, `waitForSignal`, `fail`, `scheduleList`, `armReconcile`, `armSilence`, `clearTimers`, `sleep`, `takeList`, the stream half of `handleItem`, `openStream`, `closeSubscription`, `session` and `loop` (`supervisor.ts:131-343`). `supervisor.ts` keeps board state, `adopt` (as `onSnapshot`), `publish`, the poller and the public `Supervisor` API.

- [ ] Run `npx vitest run src/server/supervisor.test.ts` before moving anything. Expected: PASS (behaviour is pinned).
- [ ] Move the code. Re-run the same command and expect PASS with `supervisor.test.ts` unchanged.
- [ ] Move the stream, backoff and silence tests (`describe` blocks that exercise only the connection) into `src/server/hc-session.test.ts`. Run all checks. Check `createSupervisor` and `createHcSession` with the AST function-length script: each must be under 150 lines, and each inner function under 40. Commit.

## PR 9b: Reply flow hook (C5) · M

**Depends on:** PR 4 (`announcement` state).

Changed during work (2026-12-29): `ReplyFlow` also exposes `pickOption`, `pressKey`, `sendText({ action, confirmFirst }, value)`, `draftFor(kind)` and `editDraft(kind, text)`. The moved functions have to be reachable from the panel, and the draft moved with `submit` because a sent reply clears it. "Below 80 lines" is measured on the `ReplyPanel` function (71 lines). The unread-prompt keypad and the status lines became two small components in the same file.

- [ ] Create `src/web/useReplyFlow.ts`: `useReplyFlow(args: { address: string; name: string; prompt: Prompt; status: AgentStatus; send: SendReply; onSent: () => void; onPromptChanged: (prompt: Prompt) => void }): ReplyFlow`. `ReplyFlow` holds `busy`, `notice`, `announcement`, `confirming`, `submit(action)`, `confirm(message, action)` and `cancel()`. Move `submit`, `confirm`, `pickOption`, `pressKey` and `sendText` there (`ReplyPanel.tsx:128-207`).
- [ ] `ReplyPanel.test.tsx` must pass unchanged before and after. `ReplyPanel` drops below 80 lines. Commit.

## PR 9c: Split oversized test files (C6) · M

**Depends on:** PR 9a.

Changed during work (2026-12-29, approved option A): the harness is `test-support/http-harness.ts`, not `src/server/http-harness.ts`, because `tsconfig.server.json` builds every non-test file in `src/server` into `dist` (rootDir `src`), and the harness imports `test-support/fake-hc.ts`. The output endpoint's tests go in `http-reply.test.ts` and the `listen` tests in `http-guard.test.ts`. The README line is `README.md:71`. Only `SessionPane.test.tsx` has a describe block over 150 lines ("reply panel", 271), which moved to `SessionPaneReply.test.tsx`. `reply.test.ts` (largest block 92) and `board.test.ts` (128) stay as they are.

- [ ] Split `http.test.ts` into `http-guard.test.ts` (Host, CORS, methods, token), `http-stream.test.ts`, `http-reply.test.ts` and `http-static.test.ts`, with the shared harness in `src/server/http-harness.ts` (non-test module, imported by all four). Update `README.md:65`, which names `src/server/http.test.ts`.
- [ ] Split `SessionPane.test.tsx`, `reply.test.ts` and `board.test.ts` by `describe` block where each block exceeds about 150 lines. Leave the e2e specs as they are; their length is a list of scenarios.
- [ ] The test count must stay at 754 plus the tests the earlier PRs added. Commit.

---

## Optional PR O1 (not approved): reply errors lead with what to do (U10) · S

Behaviour change: user-facing copy. Build only if approved.

- [ ] Change `replyApi.test.ts:90-115` expectations to the new copy first. Run: FAIL.
- [ ] `replyApi.ts:118`: `Herdr didn't accept the input, so nothing was sent. Check the session in Herdr, then try again (code: ${code})`. `:135`: `Meerkat couldn't send this reply. Reload the page and try again (code: ${error})`. Keep the `unsure` messages; they already say what to do.
- [ ] Screens: `asis-o1-reply-error` and `tobe-o1-reply-error`.

## Optional PR O2 (not approved): the list is one tab stop with arrow keys (U11) · M

Behaviour change: new keyboard model. Build only if approved.

- [ ] Tests first in `SessionList.test.tsx`: only the selected row (or the first row) has `tabIndex=0`; ↓/↑ move focus between rows across groups; Home/End go to the first/last row; Enter still opens. In `e2e/board.spec.ts`, Tab from the first row lands on the pane's Refresh.
- [ ] Roving `tabIndex` in `SessionList`/`SessionRow`, with a `keydown` handler on `.session-list`. No new global shortcuts; Escape keeps its current meaning.
- [ ] No pixels change. The proof is the focus order: as-is 7 rows before Refresh, to-be 1.
