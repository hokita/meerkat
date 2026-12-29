# Meerkat

A small local web app that answers one question at a glance: what needs my attention? It shows the agent
sessions of desktop [Herdr](https://herdr.dev) (Herdr.app and its core, `hc`) in one live list grouped as
Waiting for you, Done, Working and Idle, and opens a session's last lines of output in a pane. It can also
reply to a session.

## Run

Meerkat needs Node 26.15.0, pinned with [Volta](https://volta.sh) in `package.json`.

```sh
npm install
npm start
```

Then open http://localhost:4321. Herdr's core must be running for the board to fill; until Meerkat can
reach it, the page shows `Herdr is not reachable — showing last known state`. Meerkat never starts the
core itself.

Every terminal that reports an agent status gets a row, including helpers started with `hc run --bg`
that have no pane in the window. Plain shells do not. A session in `error` shows under Waiting for you
with an `error` pill. A row shows the session's name (or `(unnamed)`), its title, the question it is
waiting on (if any), and how long ago its status changed.

Selecting a row opens its pane: the address (`t7`), its place in the window (`app / 1`), the repo, the
latest update, the last reply sent from Meerkat, the output and the reply controls. The selection is kept
in the URL as `?s=<address>`. At 900 px and wider the list and the pane sit side by side, and the oldest
waiting session opens on its own. Narrower, the pane replaces the list; `All sessions` or Escape goes
back. While Herdr is unreachable, rows keep opening so the last output stays readable.

| Variable            | Default                                          | Meaning                       |
| ------------------- | ------------------------------------------------ | ----------------------------- |
| `MEERKAT_PORT`      | `4321`                                           | Port, an integer from 1-65535 |
| `MEERKAT_HC_SOCKET` | `~/.local/state/herdr-core/default/default.sock` | herdr-core API socket         |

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

Localhost only, Mac only:

- The server binds `127.0.0.1` and nothing else.
- A request whose `Host` header is not exactly `localhost:<port>` or `127.0.0.1:<port>` gets
  `421 Misdirected Request`, which stops DNS rebinding.
- No CORS headers are ever sent, so other websites cannot read responses.
- Replies are `POST`s that need a per-launch token, embedded in the page and sent back in the
  `X-Meerkat-Token` header, and a matching `Origin`. The page cannot be framed.
- Other methods get `405`.

Tests in `src/server/http-guard.test.ts` cover the Host check, the absence of CORS headers and the method
check. The allow-list tests live beside the hc client in `src/server/hc/`.

Not included: phone access, sign-in, notifications, auto-start, deploys.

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
