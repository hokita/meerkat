# Port Meerkat to desktop Herdr (herdr-core): survey and design

Implemented in #14. Layout superseded by #27–#30: one grouped list and a pane replace the columns and cards.

Date: 2026-12-12. Status: approved by the user on 2026-12-12 (decisions below). Sources: the installed `hc` 0.1.23
(`hc --skill`, `hc --help`, `hc <cmd> --help`, `hc schema`), `herdr-app --skill` and `herdr-app commands`,
plus read-only probes of the user's running core (`hc ls`, `hc get`, `hc read`, `hc events`,
`terminal.list`/`terminal.read`/`events.subscribe` over the socket). Nothing in the user's core or window was
changed.

## What breaks today

Meerkat talks only to the old terminal Herdr server over `~/.config/herdr/herdr.sock`. That socket no longer
exists (only a stale `herdr.sock.agent` link remains), so every request fails with `ENOENT`. Meerkat starts,
shows `Herdr is not reachable — showing last known state` forever and the board stays empty. The output
drawer and replies answer `503 herdr_unreachable`. Nothing else is broken: the web UI, the guard, the
prompt recognizer and the progress extractor are protocol-independent.

## Part 1: every place Meerkat talks to the old Herdr

| # | Where | What it uses (old Herdr) |
| - | ----- | ------------------------ |
| 1 | `src/server/main.ts` `readConfig` | Env `MEERKAT_HERDR_SOCKET`, default `~/.config/herdr/herdr.sock` |
| 2 | `src/server/herdr/client.ts` | Unix socket, one JSON request per connection, newline-delimited replies, `{id, method, params}` (not JSON-RPC 2.0), 5 s timeout; long-lived connection for `events.subscribe` |
| 3 | `src/server/herdr/lines.ts` | Newline splitter with an 8 MiB line cap |
| 4 | `src/server/herdr/allowlist.ts` | Read methods `session.snapshot`, `events.subscribe`, `events.wait`, `agent.list`, `agent.get`, `agent.read`; reply methods `agent.prompt`, `agent.send_keys`, `pane.send_text` |
| 5 | `src/server/herdr/protocol.ts` `parseSnapshotResponse` | `session.snapshot` → `result.type = session_snapshot`, `snapshot.agents[]` (`pane_id`, `workspace_id`, `name`, `agent_status`, `agent`, `terminal_id`, `cwd`, `terminal_title(_stripped)`), `snapshot.workspaces[]` (`workspace_id`, `label`, `worktree.repo_name`), `protocol` |
| 6 | `protocol.ts` `subscribeParams`/`parseStreamLine` | Subscriptions to `pane.created/closed/updated/exited/agent_detected`, `workspace.created/renamed/closed`, per-pane `pane.agent_status_changed` (`pane_id`, `workspace_id`, `agent_status`, `title`); `subscription_started` ack; errors as `{error:{code,message}}` |
| 7 | `src/server/supervisor.ts` | Snapshot → subscribe (resubscribe when the pane set changes) → debounced re-snapshot on topology events and unknown panes → 60 s reconcile → backoff 0.5–5 s on failure; `herdr: connecting/connected/disconnected` |
| 8 | `src/server/read-screen.ts` | `agent.read {target, source: recent_unwrapped, lines: 120, format: text, strip_ansi}`; on `agent_not_idle` retry with `source: visible` |
| 9 | `src/server/read-prompt.ts` | Same read, plus `agent.read {source: visible, format: ansi}` to tell Claude's faint placeholder/suggestion from a real draft in the prompt box |
| 10 | `protocol.ts` `parseReadResponse` | `result.type = pane_read`, `read.text`, `read.truncated`; `agent_not_found` → gone |
| 11 | `src/server/herdr/reply-sender.ts` | `agent.prompt {target, text}` (type + Enter), `agent.send_keys {target, keys}` (`1`–`9`, `enter`, `esc`), `pane.send_text {pane_id, text}` (type, no Enter); 5 s timeout |
| 12 | `src/server/reply.ts` | Error codes from Herdr (`HerdrProtocolError.code`) passed to the UI as `herdr_error` + `code`; `malformed`/transport errors are "uncertain" |
| 13 | `src/server/pane-id.ts` | Card key and URL segment are pane ids `w<id>:p<id>` |
| 14 | `src/server/board.ts` | Repo from workspace `worktree.repo_name`, else `~/.herdr/worktrees/<repo>/…`, else cwd basename; `since` is Meerkat's own clock (lower bound after a snapshot) |
| 15 | `src/server/prompt.ts` | Recognizes Claude only when `agent === 'claude'` |
| 16 | `src/shared/types.ts` | `AgentStatus = idle/working/blocked/done/unknown`; `Card.paneId`, `workspaceId`, `terminalId` |
| 17 | `src/web/*` | Card shows name (or `(unnamed)`), repo, title, progress, last reply, `workspaceId`, status pill, elapsed; drawer and replies call `/api/sessions/<paneId>/output|reply`; banner text "Herdr is not reachable" |
| 18 | Tests | `test-support/fake-herdr.ts` (fake socket server speaking the old protocol), `test-support/herdr-methods.ts` (old method list for the allow-list test), `e2e/fixtures.ts` (spawns Meerkat with `MEERKAT_HERDR_SOCKET`), `fake-herdr.test.ts`, `protocol.test.ts`, `client.test.ts`, `allowlist.test.ts` |
| 19 | `README.md` | Env table (`MEERKAT_HERDR_SOCKET`), "Promises" section listing the old methods |

No `herdr` CLI calls and no `HERDR_ENV` use anywhere: Meerkat only ever used the socket.

## Part 2: what desktop Herdr offers

`hc` and the window are separate. herdr-core runs terminals and exposes the same API the CLI uses:
"JSON-RPC 2.0, one message per line on the hc socket", protocol generation 1. The user's socket is
`~/.local/state/herdr-core/default/default.sock` (same value as `HC_TERMINAL_SOCKET` inside hc terminals).
A probe showed `terminal.list` works on a fresh connection without `hello`. `herdr-app` only drives the
window (spaces, tabs, panes); Meerkat needs nothing from it, and every useful fact it shows (`where`,
`herdr.space`, `herdr.tab`) already appears as a terminal label in hc.

Relevant API (`hc schema`):

- `terminal.list {all?, labels?}` → `{terminals: Terminal[], hidden_finished, machines}`
- `terminal.get {terminal}` → `Terminal`; `not_found` error
- `terminal.read {terminal, lines}` → `{text, complete, how: screen|history|stitched, why: working|blocked|error|null}`
  Plain text only (no ANSI). While `working`/`blocked`/`error` a history read returns only the screen, with
  `complete: false` and `why` set.
- `events.subscribe {terminal?, labels?, children_of?}` → `{seq, terminals, channel}`, then notifications
  `{"method":"event","params":{"type","terminal","seq","data"}}` for created, lost, restarted, keep,
  finished, removed, status, turn, title, labels, size, doc; `heartbeat` every 15 s; `missed` plus a fresh
  snapshot for a subscriber that fell behind. Observed status event: `data = {status, status_ms, reported, records}`.
- `terminal.send {terminal, text, force?, if?}` → `{turn, status, started}`: paste and Enter, after the
  person's unfinished draft (up to 60 s since their last key) or ~3 s of quiet; refuses `blocked` unless `force`.
- `terminal.keys {terminal, keys[]}` → `{turn, status}`: named keys (`enter`, `esc`, `a`, …) after ~3 s of quiet.
- Errors: `{"error":{"code":-32000,"message","data":{"kind","hint"}}}` with stable `data.kind`
  (`not_found`, `finished`, `blocked`, `unavailable`, `status_mismatch`, `invalid_params`, …).

`Terminal` fields used: `address` (`t7`, never reused on this core), `name` (from `--name`, often null),
`state` (`live`/`finished`), `status` (`{app, state, msg?, title?, kind?, progress?}` or null),
`status_ms` (when the word last changed), `title` (terminal title, e.g. Claude's session title), `cwd`
(launch folder), `foreground.cwd` (current folder), `labels.where` (e.g. `app / 1`), `parent`, `turn`.
Status words: `idle`, `working`, `done`, `blocked`, `error`; null for plain programs. `status.app` is
`claude-code` for Claude Code (old Herdr said `claude`).

## Part 3: mapping

Legend: **D** direct equivalent, **A** needs a different approach, **N** no equivalent (feature changes).

| Old | New | Mark |
| --- | --- | ---- |
| Socket `~/.config/herdr/herdr.sock`, `MEERKAT_HERDR_SOCKET` | `~/.local/state/herdr-core/default/default.sock`, new env `MEERKAT_HC_SOCKET` | D |
| Own `{id, method, params}` envelope | JSON-RPC 2.0 `{jsonrpc:"2.0", id, method, params}`, errors with `data.kind` | A (small) |
| `session.snapshot` (agents + workspaces) | `terminal.list {}`; keep live terminals whose `status` is not null (agents that report) | D |
| `events.subscribe` with per-pane subscriptions, resubscribe when panes change | One `events.subscribe {}` for everything; its result already carries the snapshot; no resubscribe needed | A (simpler) |
| `pane.agent_status_changed` | event `type: status`, `data.status.state`, `data.status_ms` | D |
| `pane.*`/`workspace.*` lifecycle events | events `created`, `lost`, `restarted`, `finished`, `removed`, `labels` → debounced `terminal.list`; `title` event applied directly; `missed` → re-list | D |
| Stream liveness (socket close only) | also a `heartbeat` every 15 s; treat 45 s of silence as a dead stream | A (better) |
| `subscription_started` ack | the `events.subscribe` result line | D |
| Pane id `w1:p1` as key and URL segment | terminal address `t7` (`^t[0-9a-z]+$`); remote `machine/t7` not shown (the user has no machines) | A |
| `agent_status` idle/working/blocked/done/unknown | idle/working/blocked/done/**error**; unknown words → `unknown` | A |
| `agent` = `claude` | `status.app` = `claude-code` | A |
| `name` | `name` (hc `--name`); null for agents opened from the window → `(unnamed)` as today | D |
| `terminal_title_stripped` | `title` | D |
| `workspace_id` shown on the card | `labels.where` (`app / 1`); card shows address and where | A |
| Repo from `worktree.repo_name` | no equivalent; `~/.herdr/worktrees/<repo>` rule still holds (herdr-app's default worktree folder), else basename of `foreground.cwd ?? cwd` | A |
| `since` = Meerkat clock, lower bound after restart | `status_ms` from core: exact, not a lower bound | A (better) |
| `terminal_id` (session identity in the fingerprint) | address is permanent per core; drop the separate id | A |
| `agent.read recent_unwrapped` 120 lines, retry `visible` on `agent_not_idle` | `terminal.read {lines: 120}`; one call; `why !== null` means "screen only" (old `visible`) | D |
| `agent.read format: ansi` (faint placeholder vs real draft) | `hc read` is text only; `terminal.attach` gives a raw byte stream that would need a terminal emulator | **N** |
| `agent_not_found` → gone | `not_found` (and `finished`) → gone | D |
| `agent.prompt` (type + Enter) | `terminal.send {text}` (+ waits for the person's draft, up to ~60 s) | D, slower |
| `agent.send_keys` `1`–`9`/`enter`/`esc` | `terminal.keys {keys}` (~3 s quiet first) | D, slower |
| `pane.send_text` (type without Enter): free-text answer after picking "Type something" | `terminal.send {text, force: true}` (paste + Enter; force because the dialog is `blocked`) replaces send_text + enter | A |
| `pane.send_text` (type without Enter): keypad text box on unrecognized screens | no "type without Enter"; `terminal.keys` takes key names, not text | **N** → becomes paste + Enter |
| 5 s reply timeout | sends/keys can take ~3 s, sends up to ~60 s behind a draft → 75 s reply timeout | A |
| Allow-list over old methods; test over the old schema list | Allow-list over `terminal.list`, `terminal.read`, `events.subscribe` (read) and `terminal.send`, `terminal.keys` (reply); test over every method in `hc schema` 0.1.23 | A |
| `progress` from screen scraping | same scraping over `terminal.read`; `status.msg` exists (Claude's own one-liner) but is not used in this port | D |
| Fake Herdr socket server for unit and e2e tests | fake hc socket server speaking JSON-RPC 2.0 | A |

## Part 4: design

### Intent

The user moved from terminal Herdr to Herdr.app. Meerkat should show the same board (Waiting for you, Done,
Working, Idle), output drawer and replies for the agents Herdr.app runs, and nothing should remain of the old
Herdr integration.

### Approaches

1. **Talk JSON-RPC to the hc socket directly (recommended).** Closest to today's code: the client already
   does newline-delimited JSON over a Unix socket. One subscription replaces the snapshot/resubscribe dance.
   Meerkat never starts the core (if the core is down it shows "not reachable", as today). Meerkat sends no
   `caller`, so messages arrive as typed, with no `<hc from=…>` tag. Cost: Meerkat hard-codes the socket
   default (overridable with `MEERKAT_HC_SOCKET`); the API is published (`hc schema`) but the path rule is
   only implied (`HC_SESSION`, XDG state dir).
2. **Spawn the `hc` CLI** (`hc events`, `hc ls`, `hc read --json`, `hc send`, `hc keys`). hc finds the
   socket itself. Cost: a process per read (the progress poller reads every 10 s per working agent); a CLI
   call may start a stopped core; when Meerkat runs inside an hc terminal, `hc send` takes `HC_TERMINAL_ID`
   as the caller and tags the message `<hc from="…">`, so the agent would see Meerkat's answer as a child
   report; the e2e tests would need a fake `hc` binary on PATH.
3. **`hc connect` as a child process** (the protocol over its stdin/stdout). Socket discovery for free, but
   still a process to supervise and still may start the core; no gain over 1.

### What stays the same for the user

`npm start`, port 4321, the four columns and their order, progress lines, the drawer, choice and permission
buttons with the approve confirm, the prompt Send box, the keypad, idempotent replies, the localhost guard
and token. Banner text stays "Herdr is not reachable" (it is still Herdr).

### What changes

- Cards come from hc terminals that report a status: every Claude Code (and other reporting agent) the
  user runs in Herdr.app, including hidden sub-agents started with `hc run --bg` (they report too). Plain
  shells are not shown.
- New status `error` → Waiting for you column, red pill, Reply available (keypad fallback).
- Card footer shows the address and the Herdr place (`t7 · app / 1`) instead of `w1`.
- Elapsed time is exact (from `status_ms`) also right after Meerkat starts.
- Replies may take a few seconds (hc waits for ~3 s of quiet, longer if the person is typing in that
  terminal). The UI already shows a pending state.
- **Dropped/changed (no equivalent):**
  1. Faint suggestion vs draft: with text in Claude's prompt box (a dim suggestion such as
     `Try "fix lint errors"`), Meerkat can no longer prove it is not a typed draft, so it shows the safe
     fallback (output + keypad, Esc behind a confirm) instead of the Send box. An empty prompt box still gets
     the Send box.
  2. Keypad text box: hc cannot type without Enter, so the text box on unrecognized screens sends the text
     **and Enter** (never forced) and goes behind the same confirm step the digits and Enter use.

### Remove the old Herdr support? Recommendation: yes

The user no longer runs terminal Herdr and the user's rule is to build only what is used. Keeping both would
need a backend switch, two fakes, two allow-lists and two protocol parsers for a server that no longer
exists. Recommend deleting all of it in this port: `src/server/herdr/` (replaced by `src/server/hc/`),
`test-support/fake-herdr.ts`, `test-support/herdr-methods.ts`, `MEERKAT_HERDR_SOCKET`, pane-id parsing,
workspace/worktree repo lookup, the old README promises. Old plans/specs in `docs/` stay as history.

### Decisions left to the builder

Internal names (`HcClient`, module layout), exact debounce/backoff values (keep today's), test helper shapes.
`Card.paneId` → `Card.address`, `workspaceId` → `where`, `terminalId` removed (my call, renames ripple
through web and tests but leave no misleading pane names behind).

### Decisions (user, 2026-12-12)

1. Approach 1: talk JSON-RPC directly to the hc socket.
2. Remove all old-Herdr support.
3. Keypad text box on unrecognized screens: paste + Enter (`terminal.send`), behind a confirm step, without
   `force` (a blocked screen refuses it with `herdr_error` / `blocked`).
4. `force: true` only for the user's own typed free-text answer to a choice list, after they press Send.
5. Show every reporting terminal, including hidden sub-agents with no pane in the window.
