# Meerkat Triage Inbox Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the four-column board and modal drawer with a mail-client layout: a grouped session list on the left (Waiting for you / Done / Working / Idle) and the selected session open on the right; on a phone the list opens a detail page.

**Architecture:** The server, the `BoardView` stream and the reply endpoint stay. The web app swaps `Board`/`Card` for `SessionList`/`SessionRow` (step 1), turns `OutputDrawer` into a non-modal `SessionPane` with selection in the URL (step 2), reworks the answer controls (step 3), and adds the parsed question to waiting rows plus auto-selection (step 4).

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest 5 + Testing Library, Playwright 1.65 against the fake Herdr core (`test-support/fake-hc.ts`).

**Spec:** the approved proposal "meerkat: recommend the Triage inbox redesign" (approved 2026-12-28, published at https://claude.ai/artifact/6fCzKGyH8ewjMhznAi2rwQ). Its as-is was captured on `db91e79`; this plan was checked against `origin/main` `99db6b9` on 2026-12-28.

## Global Constraints

- One PR per step, in order. Each PR keeps every current check green: `npm run check:node-pins`, `! git ls-files -ci --exclude-standard | grep .`, `npm run lint`, `npm run lint:unused`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`. The repo has no emulator suite.
- Red/green TDD for every behaviour change. No code comments, no lint suppression, no type escapes.
- Unchanged: server, hc allowlist, README promises (input only through the reply endpoint after a re-read), live updates, reply semantics and the confirm step, colour tokens for light and dark.
- Decisions from PRs #16–#26 stay unless a row below says otherwise: one filled primary per view in near-black `--text` (#18), blue `--focus` only for focus (#18), font sizes 12/14/16 only (#19), sentence-case headings (#19), `--radius` 6px plus `--radius-full` (#26), stale rows readable with a dashed `--muted` border (#17), request shown once (#24), loading skeleton until Herdr answers (#25), copy from #21 (`No agent sessions yet. One appears here when Herdr reports its status.`, `Nothing here`, `Send reply`).
- Screens and tests use fixture sessions on the fake Herdr core only.

## Deviations from the proposal

| # | Proposal says | This plan does | Why |
|---|---|---|---|
| D1 | Step 1: two-pane shell, rows still open the drawer | Step 1 ships the list full width; the right pane arrives in step 2 | An empty right pane in step 1 would be a dead area (unslop rule 18) |
| D2 | Rows: name, title, age (no say on progress, last reply, place) | Progress sentence, last reply and `t3 · docs / 1` move from the card into a `SessionMeta` block in the drawer header (step 1), then the pane header (step 2) | Keeps #6 and #7 visible without making rows multi-line |
| D3 | No status pills | Rows keep the `error` pill only | `blocked` and `error` share Waiting for you; the pill is the only thing that tells them apart |
| D4 | Blue primary button and blue selected row (mockup) | Primary stays near-black (#18); the selected row uses the neutral `--idle-bg` fill plus `aria-current` | #18 reserved blue for focus; unslop rules 1 and 9 rule out a coloured left bar or a second accent |
| D5 | Pane heading about 20px (mockup) | 16px, weight 650 | #19 type scale 12/14/16 and its e2e test |
| D6 | Step 3: "the request no longer repeats in the output"; mockup shows a request box above the answers and output below | Dropped. #24 already shows the request once, in the output, above the buttons. The pane keeps output-first for `permission` and `unrecognized` | Main solved the duplicate differently and #24 measured the request staying in view above `Yes` |
| D7 | Step 5: empty list message, list skeleton, Herdr-down banner with readable stale rows | Dropped as a step. #21, #25 and #17 already did these for the board; step 1 carries each into the list with its tests. Pane-only states (nothing selected, session closed, Herdr down) are in step 2 | Main already has them |
| D8 | Numbered answers with "keys 1-9 kept"; risk "keys 1-9 and Enter must not fire while focus is in the list" | Main has no keyboard shortcuts for 1-9; it has a `Keypad` of buttons (1-9, Enter, Esc) for screens Meerkat can't read. Step 3 keeps those buttons and shows option numbers as text. No global key shortcuts are added | Adding shortcuts is a new feature that sends input; ask first |
| D9 | "Board data model unchanged"; step 4 "prompt.ts already parses it" | Step 4 adds `question: string \| null` to `Card`, filled from the screen read the progress poller already makes | The board stream carries no prompt today; only `/output` does |
| D10 | Count as a right-aligned number | Existing `.badge` next to the heading | Reuses the component (rule 20); the e2e tests read it |
| D11 | "Escape and Refresh kept" | Phone detail: Escape and `All sessions` go back to the list. Desktop: Escape moves focus to the selected row | A non-modal pane has nothing to close |
| D12 | Empty groups not shown in the mockup | Empty groups keep their heading and `Nothing here` | #21 decision |
| D13 | One-line rows in the list beside the pane (mockup squeezes name, title and age into about 260px) | Below a 560px list width, rows put the title under the name; the list is `minmax(320px, 32%)` wide, so beside the pane rows are 2 lines | One line at that width means truncating names and titles or breaking them mid-word (unslop rule 5) |
| D14 | Not covered | With no sessions the empty message takes the full width and the pane is hidden; with sessions and nothing selected the pane says `Select a session to read its output and reply.` | A blank pane beside a one-line message is dead space |
| D15 | Step 2: "OutputDrawer content moves into a non-modal pane" | The drawer's `drawer-*` classes are renamed `pane-*`, the shared button class becomes `.button`, and `styles.css` (521 lines after the move) is split into `styles.css`, `list.css`, `pane.css`, `reply.css` | Names match what the elements are; keeps each file under about 400 lines |
| D16 | Numbered answer rows (mockup: rows without radio circles, blue highlight on the picked one) | Native radio inputs in a `fieldset` whose `legend` is the question; the free-text option (`Type something.`) is one of the radios and swaps the answer Send for the text box's `Send reply`; option 1 is picked by default | Native radios give arrow keys, a visible picked state and a group name for screen readers without custom code; the default matches the mockup and the confirm step still guards approving answers |
| D17 | `autoSelect(board, current)` returns `current` only while it is on the board, else the oldest waiting session; selection on load | `autoSelect` never replaces a selection, even one that left the board; it runs only on a wide screen (over 899px) and uses `history.replaceState` | Replacing a closed selection would hide step 2's "Session closed" pane and its output; on a phone an automatic selection would skip the list; a pushed entry would make Back reopen the same session |
| D18 | Header summary `2 need you · 3 working`, `Nothing needs you` at zero | `1 needs you` in the singular, `Nothing needs you · 1 working` when only working sessions exist, no summary when there are no sessions | The empty-board message already says there are no sessions; saying "Nothing needs you" beside it repeats it |
| D19 | Waiting row: "Permission: Bash command + question" | `Bash command: Do you want to proceed?` (tool, then question) and `Color: Which color should the note use?` (header, then question), on a third line under the title | The row is narrow; "Permission:" adds a word without telling the reader more. The title stays because it says what the session was doing |

## Review Focus

1. A session leaves while selected (closed or moved group): the pane must say `Session closed` or follow it, never show another session's prompt. Step 2 test: `SessionPane` keeps the address when the card moves from waiting to done.
2. Herdr goes down while a reply is half typed: rows stay readable (dashed), Send disables, the draft stays. Step 2 e2e.
3. `?s=` names an address Herdr doesn't have, or contains reserved characters: the pane says `Herdr has no session at this address. Pick one from the list.` and fetches nothing; the address round-trips through the URL encoded. Step 2 unit tests on `readSelection`/`withSelection` and `SessionPane`, e2e with `?s=t99`. Step 4 replaces the message with auto-selection on desktop.
4. Auto-selection must not jump while the user reads another session: it only fills an empty selection. Step 4 unit test.
5. Long names, titles and questions on a 390px phone wrap, never cause page-level horizontal scroll. Step 1 e2e at 390px.

## File Structure

| File | Step | Responsibility |
|---|---|---|
| `src/web/SessionList.tsx` (from `Board.tsx`) | 1 | Groups, headings, skeleton, empty message; `shownBoard` |
| `src/web/SessionRow.tsx` (from `Card.tsx`) | 1 | One row button: name, title, error pill, age |
| `src/web/SessionMeta.tsx` | 1 | Place, repo, progress with age, last reply for one card |
| `src/web/OutputDrawer.tsx` → `src/web/SessionPane.tsx` | 2 | Non-modal pane: header, output, reply panel |
| `src/web/selection.ts` | 2, 4 | `?s=` read/write, auto-selection order |
| `src/web/ReplyControls.tsx`, `src/web/ReplyPanel.tsx` | 3 | Numbered answers, primary that names the answer |
| `src/shared/types.ts`, `src/server/board.ts`, `src/server/supervisor.ts`, `src/server/progress.ts` | 4 | `Card.question` |
| `src/web/useFocusTrap.ts` | 2 | Deleted with the modal |

---

## Step 1 PR: grouped list with one-line rows

Checked on `99db6b9`: `src/web/Board.tsx:1-98` renders `section.column` per group with `CardView`; `src/web/Card.tsx:14-49` renders six lines per card; `src/web/App.tsx:25` renders `Board`; `src/web/OutputDrawer.tsx:183-199` renders the drawer header; e2e selectors `section.column` (`e2e/board.spec.ts:36,68`) and `button.card` (`e2e/board.spec.ts:76,104,260`, `e2e/reply.spec.ts:63`).

### Task 1.1: `SessionMeta` in the drawer header

**Files:**

- Create: `src/web/SessionMeta.tsx`, `src/web/SessionMeta.test.tsx`
- Modify: `src/web/OutputDrawer.tsx` (header), `src/web/App.tsx` (pass `now`), `src/web/styles.css`

**Interfaces:**

- Produces: `SessionMeta({ card, now }: { card: Card; now: number }): JSX.Element`, rendering `.meta-place` (`t7 · api / 2`, or `t7` when `where` is null), `.meta-repo` (only when `where` does not start with `` `${repo} /` ``), `.meta-progress` + `updated 12s ago`, `.meta-last-reply` (`Answered "Yes" from Meerkat · 8s ago`). `OutputDrawer` gains `now: number`.

- [ ] Move the card-field tests from `Board.test.tsx` into `SessionMeta.test.tsx` (place, address only, repo hidden/kept, progress and age, lower bound, no progress, text not HTML, ticking, last reply, no last reply) and add `OutputDrawer.test.tsx`: `shows where the session runs and its progress in the header`. Run `npx vitest run src/web/SessionMeta.test.tsx src/web/OutputDrawer.test.tsx`: FAIL (module missing).
- [ ] Implement `SessionMeta`; render it in `.drawer-heading` under the name in place of `.drawer-repo`. Run the same command: PASS.
- [ ] Commit `Show where a session runs and its progress in the drawer header`.

### Task 1.2: `SessionList` and `SessionRow` replace the board

**Files:**

- Rename: `src/web/Board.tsx` → `src/web/SessionList.tsx`, `src/web/Card.tsx` → `src/web/SessionRow.tsx`, `src/web/Board.test.tsx` → `src/web/SessionList.test.tsx`
- Modify: `src/web/App.tsx`, `src/web/styles.css`, `e2e/board.spec.ts`, `e2e/reply.spec.ts`

**Interfaces:**

- Produces: `SessionList({ board, now, stale, onOpen })` with the same props as `Board`; `shownBoard` unchanged; `SessionRow({ card, now, stale, onOpen })`. DOM: `section.group[aria-labelledby]` > `h2.group-heading` (title + `.badge`) > `ul.group-rows` > `li` > `button.row` holding `.row-name`, `.row-title`, optional `.pill.pill-error`, `.row-age`. Skeleton: four `h2.group-heading` with one `.row-skeleton` each and the hidden `Loading sessions…` status.

- [ ] Write failing unit tests in `SessionList.test.tsx`: rows show only name, title and age (no place, no progress, no status pill for `blocked`/`done`/`working`/`idle`/`unknown`); `error` row shows `.pill-error`; four regions in order with badges `2 1 1 0`; `(unnamed)`; age ticks; `onOpen` on click and Enter; skeleton headings; one empty message; `Nothing here` ×3; `aria-disabled` when stale. Run `npx vitest run src/web/SessionList.test.tsx`: FAIL.
- [ ] Update e2e first: `section.group`/`button.row` selectors; replace `lays out four, two and one columns by width` with `the list is one column and fits the width at 1280, 1024 and 390px`; last-reply assertion in `reply.spec.ts` reads the dialog header; progress tests read the drawer header. Run `npm run test:e2e`: FAIL on the new selectors.
- [ ] Implement the rename and new markup; CSS: list is one `--surface` column with 1px `--border`, rows separated by `border-top`, row grid `minmax(8rem, 14rem) 1fr auto` collapsing to name + age over a wrapping title below 720px, stale row `border-top-style: dashed; border-top-color: var(--muted)`, `.row:focus-visible` 2px `--focus` inset, `.row:hover` `--bg` fill, `.row-skeleton` at the row height. Delete `.board`, `.column*`, `.card*`, `.pill-done/-blocked/-working` rules that no longer have users.
- [ ] Run `npm test`, `npm run test:e2e`, `npm run lint`, `npm run lint:unused`, `npm run typecheck`, `npm run format:check`, `npm run build`: all PASS.
- [ ] Commit `Show sessions as a grouped list with one-line rows`.

## Step 2 PR: reader pane

**Files:** `src/web/OutputDrawer.tsx` → `src/web/SessionPane.tsx` (and both test files), `src/web/App.tsx`, `src/web/selection.ts` + test, `src/web/SessionRow.tsx`, `src/web/styles.css`, delete `src/web/useFocusTrap.ts`, `e2e/board.spec.ts`, `e2e/reply.spec.ts`.

**Interfaces:** `readSelection(search: string): string | null` and `withSelection(search: string, address: string | null): string` in `selection.ts`; `SessionPane({ address, card, now, herdrConnected, onBack, fetchOutput?, send? })` with `role="region"` named `Session <name>` (no `aria-modal`); `SessionRow` gains `selected: boolean` → `aria-current="true"`.

- [ ] Tests first: selection round-trips `?s=t3`, ignores unknown params, rejects empty; clicking a row selects it and updates `?s=`; desktop shows list and pane side by side (≥ 900px), phone shows the list or the pane, never both; `All sessions` and Escape return to the list on phone and refocus the row; Escape on desktop focuses the selected row; Refresh kept; nothing-selected pane text `Select a session to read its output and reply`; selected card closing shows `Session closed`; Tab order list → pane with no trap; `reply.spec.ts` keeps `Cancel` focused on confirm.
- [ ] Implement; keep `loadOutput`, `merge`, epoch and reload logic from `OutputDrawer` unchanged.
- [ ] All checks; commit `Open the selected session in a pane beside the list`.

## Step 3 PR: reply controls

**Files:** `src/web/ReplyControls.tsx`, `src/web/ReplyPanel.tsx`, tests, `src/web/styles.css`, `e2e/reply.spec.ts`.

**Interfaces:** `AnswerList({ options, selected, disabled, onSelect })` renders a `radiogroup` of numbered rows (`1  Yes`); `ReplyPanel` renders one `.reply-send` button labelled `Send "<label>"` for the selected answer, defaulting to option 1; approving options still open `ConfirmPanel` with the #24 text; non-approving options send on press of the primary.

- [ ] Tests first: options are a radiogroup with numbers; primary names the selected answer; approving answer still needs the confirm and `Cancel` gets focus; free-text option still opens `Your answer`; one filled button in view; Keypad unchanged for unrecognized screens.
- [ ] Implement; all checks; commit `Pick an answer from a numbered list and send it by name`.

## Step 4 PR: waiting rows and selection

**Files:** `src/shared/types.ts`, `src/server/board.ts`, `src/server/supervisor.ts`, `src/server/progress.ts`, their tests, `src/web/SessionRow.tsx`, `src/web/selection.ts`, `src/web/App.tsx`, `e2e/board.spec.ts`.

**Interfaces:** `Card.question: string | null`; `applyQuestion(state, address, question): BoardState`; `readProgress` returns `{ progress: string | null; question: string | null }` using `recognize`; `autoSelect(board: BoardView, current: string | null): string | null` returns `current` when it is still on the board, else the waiting card with the smallest `since`, else null; header summary `2 need you · 3 working` from `board.waiting.length` and `board.working.length`, hidden while loading.

- [ ] Tests first: question parsed for permission (`Permission: Bash command` + question) and choice (`header: question`); cleared when the session leaves blocked; waiting row shows the question under the name; `autoSelect` order including the "never replaces a valid selection" case; summary text and its zero cases (`Nothing needs you`).
- [ ] Implement; all checks; commit `Show the question on waiting rows and open the oldest one`.
