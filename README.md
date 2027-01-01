# Meerkat

A small local web app that answers two questions at a glance: how is each project going, and what needs
my attention? It opens on a **Projects** board: the tickets of the projects in scope in seven stage
lanes, plus every numbered item waiting for me. The
**Timeline** tab shows when things happened: landings on `main`, deploys and tasks per repository. The
**Deploys** tab lists each deploy with the commits it shipped. The
**Sessions** tab shows the agent sessions of desktop [Herdr](https://herdr.dev) (Herdr.app and its core,
`hc`) grouped as Waiting for you, Done, Working and Idle, opens a session's last lines of output, and can
reply to it.

## Run

Meerkat needs Node 26.15.0, pinned with [Volta](https://volta.sh) in `package.json`.

```sh
npm install
npm start
```

Then open http://localhost:4321. Herdr's core must be running for the board to fill; until Meerkat can
reach it, the page shows `Herdr is not reachable — showing last known state`. Meerkat never starts the
core itself.

| Variable               | Default                                          | Meaning                                                         |
| ---------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| `MEERKAT_PORT`         | `4321`                                           | Port, an integer from 1-65535                                   |
| `MEERKAT_HC_SOCKET`    | `~/.local/state/herdr-core/default/default.sock` | herdr-core API socket                                           |
| `MEERKAT_ORCH_DIR`     | `~/ghq/github.com/hokita/orch`                   | Folder holding `TASKS.md`                                       |
| `MEERKAT_PROJECTS`     | the ten main repos (below)                       | Projects whose tickets and workers the board shows              |
| `MEERKAT_GH_COMMAND`   | `gh`                                             | GitHub CLI to run (tests use a fake)                            |
| `MEERKAT_STATE_DIR`    | `~/.local/state/meerkat`                         | Folder for `tickets.json` and the CLI's token file              |
| `MEERKAT_TAILNET_HOST` | unset                                            | Tailscale IPv4 for read-only phone access                       |
| `MEERKAT_TAILNET_NAME` | unset                                            | MagicDNS name (`*.ts.net`) the tailnet listener also answers to |

The default `MEERKAT_PROJECTS` is `aoharu,meerkat,mouse2,hamster,corgi,eagle,owlet,pigeon,gecko,unslop-shrimp`.

## Projects

Above the lanes, "Waiting for your reply" lists every open waiting item by number (see
[Waiting items](#waiting-items)); it stays when empty. Seven lanes follow: To do, In development, Test,
Review, Pre-deploy, Deploying, Done. The three before Done mean:

| Lane       | Status       | Means                                                                                     |
| ---------- | ------------ | ----------------------------------------------------------------------------------------- |
| Review     | `review`     | A Codex review (or another review step) is running now                                    |
| Pre-deploy | `pre-deploy` | Finished and reviewed; waits only for its turn in the one-at-a-time perf landing order    |
| Deploying  | `deploying`  | Being landed now: merged to `main`, CI running, deploy in progress, then the iPhone check |

Pre-deploy shows no position: the landing order is chosen by the orchestrator, and Meerkat stores
none. The lanes show exactly two kinds of card:

| Card                    | Shown when                                                                        |
| ----------------------- | --------------------------------------------------------------------------------- |
| Ticket                  | Its project, or with none its live worker's repo, is in `MEERKAT_PROJECTS`        |
| Worker without a ticket | A named live session in a project in scope that no ticket names; pill `no ticket` |

Each card shows its repo with a colour square, taken from the repo's place in `MEERKAT_PROJECTS`. A row
of repo buttons above the lanes narrows the lanes and their counts to one repo (All by default); the
choice stays in the browser. Done shows its newest 5 cards, then 20 more a click, and "Show fewer" folds
it again. When tickets name a project outside `MEERKAT_PROJECTS`, the footer names each with its count.

A ticket card gets a `needs you N` pill, linking to item N in the section, for each open item that
names the ticket.

TASKS.md rows and pull requests never become cards: a row only lends a ticket or worker the aliases,
PRs and plans of its task, and a PR shows as a chip there. Cards move without a reload: the page holds
`GET /api/projects/events` (server-sent events, `event: projects`, the whole view, sent only when it
changes: on a Herdr event, a ticket write, a change in the orch folder, or a source read). Both streams
send a visible `event: ping` every 15 s; the page reopens a stream that has been silent for 35 s, or on
wake (tab shown, `online`, `pageshow`) after 20 s of silence, and the first message is the whole view.
"Meerkat server not reachable" shows only when a stream stays down for 8 s, so a restart or a phone
waking up does not raise it.
The tailnet view gets the same stream with session titles removed; `/api/events` stays 403 there.

| Source                               | Read                                                         | Gives                                                        |
| ------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------ |
| Herdr                                | pushed, under 1 s                                            | live workers, their status and the `stage` label             |
| `TASKS.md` (orch folder)             | on change (folder watch), and every 2 s                      | task aliases, PRs and plans                                  |
| Tickets (`tickets.json`)             | on each write                                                | cards set by hand or by workers                              |
| Waiting items (`waiting-items.json`) | on each write                                                | the numbered items waiting for me                            |
| git and `ps` in each worker's folder | every 2 s                                                    | pushed HEAD; Codex review or checks running under the worker |
| GitHub history                       | every 15 s for a repo with a run in flight, else as Timeline | CI and deploy result of a pushed SHA                         |
| `gh api graphql`                     | every 60 s                                                   | state of the PRs a card links                                |

A worker's card takes the first lane that matches: its HEAD is on `origin/main` (Deploying while CI or
the deploy runs or failed, Done once deployed or passed with no deploy), then `hc label <worker>
stage=todo|dev|test|review|pre-deploy|deploying|done`, then Codex review running (Review), then checks
running (Test), else In development, where an open waiting item on its ticket clears the pill, Herdr
status `blocked` shows waiting for you, and Herdr status `done` shows worker done. A ticket's lane is its status; these rules
give its pill and place a worker without a ticket. A review
or check that ran stays shown until HEAD moves or the tree changes. Process command lines and folders
never leave the server.

A worker chip shows the status and the time since it last changed (`t6b working · 4m`,
`t79 done · 12m ago`); three dots pulse only while the session is working (still under
`prefers-reduced-motion`).

A session's pill and chip go only to the ticket it is on: of its tickets in In development, Test,
Review or Deploying, the one moved last; with none of those, its Pre-deploy ticket moved last, so the
worker that will land it shows. Its To do and Done tickets never get them. Its task's PRs and plans go
to that ticket too, or with none of those to its Done ticket moved last. The footer says when each file last changed and when GitHub was last read.

### Tickets

```sh
M=~/ghq/github.com/hokita/meerkat/scripts/meerkat
$M ticket add "Stage lanes" --project meerkat --session t7b --status dev --link https://…   # prints k1
$M ticket move k1 pre-deploy
$M ticket list
$M ticket rm k1
```

Fields: `title` (required, up to 200 characters), `project`, `status` (`todo` by default),
`session` (a Herdr worker name or address), `link` (https). The lane is always the ticket's status. A
ticket that names a live session takes over that worker's card and its task's PRs and plans; the
worker's pill still shows. Tickets live in `~/.local/state/meerkat/tickets.json` (`MEERKAT_STATE_DIR`
moves the folder), written only by the server. A broken file shows a banner and writes answer 503
until it is fixed.

The CLI calls `POST /api/tickets`, `PATCH /api/tickets/:id`, `DELETE /api/tickets/:id` and
`GET /api/tickets` on localhost (`MEERKAT_PORT`, default 4321). Writes need JSON and the launch token in
`X-Meerkat-Token`; Meerkat writes it to `~/.local/state/meerkat/token` (mode 600) at start. A request
with an `Origin` must come from Meerkat's own page. On the local page, drag a card or use its Move to
menu: a ticket moves; a worker card becomes a ticket for its session. The tailnet view cannot write.

### Waiting items

```sh
M=~/ghq/github.com/hokita/meerkat/scripts/meerkat
$M waiting add "Pick a host" --project gecko --ticket k12 --option "Cloud Run" --option "Fly" \
  --recommendation "Cloud Run: same as pigeon" --impact "Deploy waits"   # prints 82
$M waiting add "Sign in to AWS" --project sango --no-options --detail "aws login …"
$M waiting update 82 --impact "Deploy and DNS wait"    # "" clears a field; --option replaces the list
$M waiting close 82
$M waiting list            # n  project  ticket  title, open items by number; --all adds closed ones
$M waiting next 82         # moves the next number up, never down
```

Fields: `title` (what is being decided or done, up to 300 characters), `project`, `ticket` (an existing
ticket id), `options` (up to 6; `--no-options` means one action to do), `recommendation`, `impact`,
`detail` (steps, folded under "Steps" on the card), `link` (https), `since` (yyyy-mm-dd, today by
default). An empty field shows as "Not recorded". Never put secret values, tokens or passwords in an
item; name the secret slot or its console URL.

Meerkat assigns numbers: a new item takes the next number, numbers only go up, and a closed item keeps
its number, so none is reused. `--n N` (migration) is accepted only when N is the next number or above.
Items live in `~/.local/state/meerkat/waiting-items.json`, written only by the server; the API is
`GET /api/waiting[?status=open|closed|all]`, `POST /api/waiting`, `PATCH /api/waiting/:n` (fields, or
`{"status":"closed"}`) and `POST /api/waiting/next`, with the same token rules as tickets. Ticket lists
(`GET /api/tickets`, `ticket list`, `ticket_list`) add `needsYou` and `waiting`, the open item numbers
that name the ticket. Meerkat no longer reads `WAITING.json`; the orchestrator writes items only through
these commands.

### MCP server

`scripts/meerkat-mcp` is an MCP server on stdio with seven tools, calling the same API as the CLI:

| Tool             | Input                                                                                                        | Returns       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------- |
| `ticket_create`  | `title`, optional `project`, `status`, `session`, `link`                                                     | `{ ticket }`  |
| `ticket_move`    | `id`, `status`                                                                                               | `{ ticket }`  |
| `ticket_list`    | optional `project`, `status`, `session`; all given must match                                                | `{ tickets }` |
| `waiting_create` | `title`, optional `project`, `ticket`, `options`, `recommendation`, `impact`, `detail`, `link`, `since`, `n` | `{ item }`    |
| `waiting_update` | `n` and the fields to change; `null` clears one                                                              | `{ item }`    |
| `waiting_close`  | `n`                                                                                                          | `{ item }`    |
| `waiting_list`   | optional `status` (`open` by default, `closed`, `all`), `project`, `ticket`                                  | `{ items }`   |

It reads the token file on each write and only talks to localhost, so it opens no port. A refusal comes
back as a tool error with the CLI's message (`no ticket k9`, `Meerkat is not running on localhost:4321`).
It runs the built `dist/`, so `npm run install:agent` updates it; open sessions pick it up on restart.

```sh
claude mcp add --scope user meerkat -- ~/ghq/github.com/hokita/meerkat/scripts/meerkat-mcp
```

## Timeline

One lane per repository with anything in range, newest activity first, plus General for tasks without a
repo. Each column is an hour (Today) or a day (7 or 30 days, in the browser's time zone): a bar for
landings, a dot for deploys (green all succeeded, red one failed, ring one running), a bar per open task
(running, blocked, waiting for user, queued, planned) from its date to now, and the number of tasks
dated that day that are finished. `TASKS.md` only has a start date, so finished tasks are not drawn as
spans. Choosing a column lists its landings, deploys and tasks with links; choosing it again closes the
list. Range and repo are kept in the URL as `?view=timeline&range=today&repo=lynx`.

| Source                                             | Gives                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| `gh api repos/<repo>/activity?ref=refs/heads/main` | landings: pushes, force pushes, merges and pull request merges     |
| `gh api graphql`, history of `main`                | commits (SHA, parents, first message line, time) and their deploys |
| `TASKS.md`                                         | tasks with their date, status and repo                             |

A deploy is a target of a push run on `main`: the workflow if its name contains "deploy", otherwise
each job whose name before `/` contains "deploy" (`Deploy backend / deploy` is `Deploy backend`).
Jobs that were all skipped are no deploy. Cancelled, timed out and failed count as failed.
Only runs of pushes to `main` count, even on a commit that was first pushed to another branch. A
run with more than 50 jobs, or a merge with more than 20 parents, fails the read instead of showing a partial result. Only the first 10
GitHub Actions suites of a commit are read: its push run is created first, and later scheduled runs
on the same head do not count.

GitHub is read for repos pushed in the last 30 days, and only when needed: 30 days the first time or
after a day without a read, otherwise the last day of activity and the newest 50 commits of `main`
whatever their date (so a commit made earlier and pushed now is read), when the repo was pushed since,
was pushed in the last 15 minutes, or has a push run or deploy still running, at most once every 2
minutes per repo. If those 50 commits do not reach the commits already held, or miss the commit of a
run or deploy still running, the next read takes 30 days again. A 30-day read replaces the commits, deploys and
unfinished runs Meerkat holds, so ones a force push removed from `main` go; a recent read adds to them.
Commits older than 30 days stay while a kept deploy or an unfinished run points at them. A history page
of 50 commits costs about 6 GraphQL points (100 commits on one page exceed GitHub's resource limits
on hamster); a 30-day read also takes the newest 50 commits, so a
commit older than 30 days that was pushed recently is read too. A quiet repo costs no calls. The cache
is in memory, so a restart reads 30 days once again. A failed read keeps the last data and shows the
GitHub banner. The page asks for `/api/timeline` every minute, or every 5 seconds while GitHub has not
answered yet.

## Deploys

Newest first, grouped by day, filtered by the Timeline's range and repo
(`?view=deploys&range=30d&repo=corgi`). Each deploy shows its time, repo, target, result, a link to the
run, and the commits it shipped: short SHA linked to GitHub, the first line of the message, and the
commit time. Ranges longer than 5 commits fold.

A deploy shipped the commits reachable from its commit and not from the commit of the target's previous
successful deploy, worked out from the cached history without further calls. Targets match without
regard to case. So a failed or running deploy lists what it tried, and the next success lists those
commits again. A deploy of a target with no earlier successful deploy in 30 days lists only its own
commit. A range that reaches a commit Meerkat does not hold (older than 30 days, or no longer on `main`)
says so. A redeploy of the same commit says it shipped no new commits. Commit bodies and authors are
not kept or served. The page asks for `/api/deploys` every minute while the tab is open.

## Sessions

Every terminal that reports an agent status gets a row, including helpers started with `hc run --bg`
that have no pane in the window. Plain shells do not. A session in `error` shows under Waiting for you
with an `error` pill. A row shows the session's name (or `(unnamed)`), its title, the question it is
waiting on (if any), and how long ago its status changed.

Selecting a row opens its pane: the address (`t7`), its place in the window (`app / 1`), the repo, the
latest update, the last reply sent from Meerkat, the output and the reply controls. The selection is kept
in the URL as `?view=sessions&s=<address>`; older `?s=<address>` links still open it. At 900 px and wider the list and the pane sit side by side, and the oldest
waiting session opens on its own. Narrower, the pane replaces the list; `All sessions` or Escape goes
back. While Herdr is unreachable, rows keep opening so the last output stays readable.

## Reply from the board

Meerkat can answer a session from its pane. It understands Claude Code choice lists, permission
prompts (any approving option asks for a confirm step first) and a session waiting at an empty prompt.
For anything else it shows the output with a keypad (1-9 and Enter ask for a confirm, Esc does not) and a
text box whose text is sent with Enter after a confirm, or only Esc, behind a confirm, when the prompt
box may hold a draft (an idle or done session). Text in Claude's prompt box counts as a possible draft,
since hc reads the screen as plain text and a dim suggestion looks the same as typed text.

hc delivers input after about three seconds of quiet, and waits for someone typing in that terminal to
finish, so a reply can take a few seconds. Meerkat waits up to 75 seconds for it.

Answering a worker from Meerkat skips the orchestrator's relay. The pane header shows `... from Meerkat`
after a reply.

## Promises

Meerkat sends input only through the reply endpoint, and only after it re-reads the screen. The hc
client sends the read methods `terminal.list`, `terminal.read` and `events.subscribe`, plus exactly two
that change things: `terminal.send` and `terminal.keys`. Every other method (`terminal.run`,
`terminal.kill`, `terminal.interrupt`, `server.stop`, ...) is refused before a socket is opened. A unit
test tries every method in the `hc schema` of herdr-core 0.1.23. Only a free-text answer to a choice
list is sent with `force`, because that dialog stays blocked while it waits for the text.

Local by default, Mac only:

- The server binds `127.0.0.1`, plus the Tailscale address when `MEERKAT_TAILNET_HOST` is set.
- A request whose `Host` header is not exactly `localhost:<port>` or `127.0.0.1:<port>` gets
  `421 Misdirected Request`, which stops DNS rebinding.
- No CORS headers are ever sent, so other websites cannot read responses.
- Replies are `POST`s that need a per-launch token, embedded in the page and sent back in the
  `X-Meerkat-Token` header, and a matching `Origin`. The page cannot be framed.
- Other methods get `405`.

Tests in `src/server/http-guard.test.ts` cover the Host check, the absence of CORS headers and the method
check; `src/server/http-remote.test.ts` covers the read-only tailnet listener. The allow-list tests live beside the hc client in `src/server/hc/`.

Not included: sign-in, notifications, deploys.

## Phone and auto-start

```sh
npm run install:agent
```

installs a LaunchAgent (`~/Library/LaunchAgents/dev.meerkat.plist`) that builds Meerkat, starts it at
login with the Volta-pinned Node, restarts it if it exits, and logs to `~/Library/Logs/meerkat.log`. If
`tailscale ip -4` gives an address it also sets `MEERKAT_TAILNET_HOST`, and Meerkat listens there too:
open `http://<that address>:4321` on a phone in the same tailnet. It also sets `MEERKAT_TAILNET_NAME` to
the Mac's MagicDNS name from `tailscale status --json`, so `http://<name>.ts.net:4321` works as well.

That second listener is read-only:

- It binds only the Tailscale address; Meerkat refuses to start if `MEERKAT_TAILNET_HOST` is outside
  `100.64.0.0/10`.
- It answers only to `Host: <that address>:<port>` or `<MEERKAT_TAILNET_NAME>:<port>` (`421` otherwise).
- It serves the page, `/api/projects`, `/api/timeline` and `/api/deploys`, with each standalone worker
  card titled by the worker's name or address instead of its live session title. The waiting section
  shows each open item's number, project, title, options, recommendation, impact, steps, ticket, link
  and since date; closed items and their timestamps are not sent. `/api/tickets` and `/api/waiting`
  answer `403`. The timeline and
  deploys carry no session data; deploys include commit subjects of private repos, as the board includes
  their pull request titles. The session stream, output and replies get `403`, and the page carries no
  reply token, so the phone shows the Projects, Timeline and Deploys tabs without the Sessions tab.
- Any device in the tailnet can open it. Restrict that with a Tailscale ACL if other people or shared
  devices are in the tailnet.

Remove it with `launchctl bootout gui/$(id -u)/dev.meerkat` and delete the plist.

## Develop

```sh
npm test
npm run lint
npm run lint:unused
npm run typecheck
npm run format:check
npm run check:node-pins
npm run test:e2e
```

`npm run test:e2e` drives Chromium through Playwright on port 43219; install the browser once with
`npx playwright install chromium`. Tests use a fake herdr-core socket and never touch the real core.
