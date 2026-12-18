# CLI Reference

Complete command reference for **bdg** (Browser Debugger CLI).

**Interrupting a command.** Ctrl-C (SIGINT) or SIGTERM during any command, from the moment Node has started (tens of milliseconds after spawn on an idle machine, longer under load; a SIGINT earlier kills the process by signal, with no exit code or envelope, so a caller that interrupts very early must treat a signal death like 130), also while bdg is still loading, exits 130 (143 for SIGTERM) and says so: with `--json`, one error envelope on stdout (`{"success": false, "error": "Interrupted", "exitCode": 130, "suggestion": "…"}`), otherwise one line on stderr (`Interrupted. …`). The suggestion says what may already have happened: an action sent to the page (`dom click`, `fill`, `submit`, `press-key`, `hover`, `scroll`, `page navigate`/`reload`/`back`/`forward`/`emulate`/`close`, `state load`, `bdg cdp <method>` other than the two below) may have reached it (`The click may already have reached the page; check with bdg peek before repeating it`); with `--out` the suggestion also names the file (`…; the file /tmp/t.ndjson may or may not have been written; check /tmp/t.ndjson and bdg peek before repeating it`), as the daemon still ends the collection and writes it after the client is gone, so `bdg cdp` with event flags (`--collect`, `--until`, `--out`) never says to run it again; a `eval` script, or the script of `bdg cdp Runtime.evaluate` / `Runtime.callFunctionOn`, still running is stopped on the page the same way (with or without `--collect`; another terminal's running script is never stopped), so the next command answers at once (`The script was stopped on the page if it was still running; changes it made before the stop may remain; …`); `bdg stop` says the stop request may already have been sent and `bdg cleanup` that it may already have ended processes or removed files (check with `bdg status`); a file command (`network har <file>`, `state save`) says the file was not written (an existing file is unchanged), or, once its write had started, that it may or may not have been written (the file is then either the complete new one or as it was, and no temp file is left next to it); a read only says to run it again. The request already sent to the session is not recalled: the session finishes it and drops the answer. A second Ctrl-C exits at once. Some commands report an interrupt their own way (below): `bdg <url>` cancels the start, `dom screenshot` cancels the capture, `page switch` says whether the session moved, and follow modes stop with their stop line.

**`--json` right after an option that takes a value** (`bdg network list --last --json`) is a usage error, not the option's value: exit 81 with one error envelope under `--json` (`Option --last needs a value, but --json follows it`, suggestion: give the option a value, or write the long form `--last=--json` to use the text as the value; a short flag has no `=` form). It applies to every command and to `bdg <url>`, before anything starts. `--json` inside a value (`--params '{"--json":1}'`), attached with `=`, or after a literal `--` is a value.

## Stability policy

bdg follows [Semantic Versioning](https://semver.org) from 1.0.0. This section says what "breaking" means for a CLI whose main users are scripts and coding agents.

### Stable: changing it needs a major version

- **Command and flag names**, including short forms, and the arguments they take. A flag's unit (`--timeout <ms>`, `--stop-after <seconds>`) and its default value count as part of its name.
- **Exit codes**: the codes listed under `exitCodes` in `bdg --help --json` (also in the bdg skill's [exit code table](../.claude/skills/bdg/SKILL.md)) and what each one means. Which code a given situation gets is stable where this reference names it (e.g. an element a selector does not match exits 83).
- **The `--json` envelope**: `version`, `success`, `data`, `error`, `exitCode`, `suggestion`, `warnings` (present only when non-empty), and the `--ndjson` record shapes (`type`, and the fields documented for each type).
- **The shape of `bdg --help --json`**: its top-level keys and the fields of commands, options and exit codes.
- **Documented `data.*` fields**: a field this reference documents keeps its name, type and meaning. It may become absent only in the situations the reference already describes as "absent when …".
- **Public environment variables** (table below).

### May change in a minor version

- **Human-readable output**: wording, layout, symbols, colours, line order. Parse `--json`, not the text.
- **Suggestions and hints**: the text of `suggestion` and of hint lines.
- **Verdict heuristics**: when bdg judges an action as failed or changed, e.g. when `dom fill` exits 90 for a value the page did not keep, what counts as a message under `New text:` / `Shown:`, when a page counts as still changing. The exit codes and fields that report a verdict are stable; the rules that reach it are improved in minor versions.
- **New `data.*` fields**, new commands, new flags, new `--ndjson` record types, new exit codes for situations that had none. Read JSON leniently: ignore fields you do not know.
- **Undocumented fields** (present in output, absent from this reference).
- **The minimum Node.js version** (`engines` in `package.json`), raised only to a Node release that is in maintenance or active LTS.
- **Internal and test environment variables** (table below), file names and formats inside the session directory (`~/.bdg`), and the daemon's IPC protocol.

### Renaming and removing

A command, flag or documented field is not renamed or removed in a minor. When a minor introduces a better name, the old spelling keeps working with a warning (a `Warning:` line on stderr, an entry in `warnings` in `--json`) until the next major, where it exits 81 naming its replacement. The rename table (`src/utils/renames.ts`, documented under [Renamed and deprecated names](#renamed-and-deprecated-names)) drives both. Coming from 0.x: [Migrating from 0.x to 1.0](#migrating-from-0x-to-10).

### Environment variable classes

| Variable | Kind | What it does |
|---|---|---|
| `BDG_SESSION` | public | Session name, same as `--session` |
| `BDG_SESSION_DIR` | public | Session directory instead of `~/.bdg` |
| `BDG_CHROME_FLAGS` | public | Extra Chrome flags for a launched Chrome |
| `BDG_NO_SANDBOX` | public | `1`/`true`/`yes`: launch Chrome without its sandbox (restricted containers) |
| `BDG_IPC_TIMEOUT_MS` | public | CLI ↔ daemon round-trip limit (default 45000) |
| `BDG_DEBUG` | public | `1`: debug lines on stderr (their content is not stable) |
| `CHROME_PATH` | public | Browser binary bdg launches |
| `BDG_ATTACH_REQUIRE_WS_URL` | internal | Makes `bdg attach` refuse to read a running Chrome's `DevToolsActivePort` (test and agent harnesses) |
| `BDG_PORT_REGISTRY_DIR` | internal | Directory of the port claims of parallel sessions |
| `BDG_TEST_*` | test | Test-suite hooks (`BDG_TEST_SESSION_PARENT`, `BDG_TEST_HOME_DIR`, `BDG_TEST_STARTUP_GATE`, `BDG_TEST_EVAL_*`, `BDG_TEST_PAGE_READY_MS`, …); never set them outside bdg's tests |

How each public variable behaves is under [Environment Variables](#environment-variables).

## Session Lifecycle

### Start a session
```bash
bdg localhost:3000
# Launches daemon in background
# Returns immediately after handshake

bdg https://example.com --chrome-flags "--ignore-certificate-errors"
BDG_CHROME_FLAGS="--ignore-certificate-errors" bdg https://localhost:5173   # Same, via environment

CHROME_PATH=/usr/bin/microsoft-edge bdg localhost:3000   # Launch another Chromium-based browser (Edge)
bdg localhost:3000 --viewport 1280x800       # Exact viewport (CSS px) for the whole session
bdg localhost:3000 --color-scheme dark       # Emulate prefers-color-scheme: light or dark
bdg localhost:3000 --dialog dismiss          # Answer JavaScript dialogs with Cancel (default: accept)
bdg localhost:3000/admin --state login.json  # Restore cookies and storage saved by bdg state save first (see below)
```

The start output is a few lines: the target, notices (session name, HTTP error, auto-stop), the most useful next commands and a pointer to `bdg --help`. `-q` prints one line.

- A command quoted as one argument (`bdg "page info"`, also `"page   info"` and a close typo such as `"pagee info"`) exits 80 with `Invalid URL format: 'page info' (contains spaces)` and the suggestion `Did you mean: bdg page info?`, before any session starts. A real URL with spaces (`bdg "https://example.com/a b"`, `"example.com/a b"`) keeps the `%20` hint.
- A mistyped command word gets `Did you mean: bdg <command>?` only when it is close: at least 3 characters and within 1 edit (up to 5 characters) or 2 edits (longer), case ignored (`bdg PEEK` suggests `bdg peek`). Words like `foo`, `bdg` or `blorp` get `Run "bdg --help" for commands`. `bdg localhost:abc` exits 80 naming the invalid port; when `bdg localhost` is refused, the suggestion says bdg added `http://` and gives the `https://` form to try.
- `--viewport <WxH>` (e.g. `1280x800`; `X`, `×` and `,` work too, each side 1-10000) gives the page exactly that viewport for the session, through navigations and reloads (`Emulation.setDeviceMetricsOverride` at the display's pixel ratio). A launched Chrome also opens its window at that size, so tabs the page opens get it too. It works with `--chrome-ws-url`: the override belongs to the session's connection and Chrome drops it when the session ends. Without it, a launched Chrome opens a 1920×1080 window (the viewport is smaller by the scrollbar, and by the browser UI in a visible window). Invalid values exit 81
- `--color-scheme light|dark` emulates `prefers-color-scheme` for the session (`Emulation.setEmulatedMedia`). Without it the page sees the system setting: headless Chrome follows the OS, so a dark OS renders dark pages. Other values exit 81 with a suggestion
- `--dialog accept|dismiss` sets how the session answers JavaScript dialogs (`alert`, `confirm`, `prompt`), page loads and navigations included (default `accept`); a DOM action can choose otherwise for its own dialogs (see [Form Interaction](#form-interaction)). `beforeunload` is still accepted, so navigation is never blocked. Case does not matter (`Dismiss` works); other values exit 81 with a suggestion, and the words of a dialog's buttons point to the answer they mean (`--dialog cancel` or `no`: `Did you mean: dismiss?`; `ok` or `yes`: `Did you mean: accept?`). Dialogs answered while the page loads are listed in the start output (`Dialog: confirm() dismissed: "Continue?"`, JSON `data.dialogs`), as `page navigate`/`reload`/`back`/`forward` list theirs, and `bdg status` shows a dismiss default (`Dialogs: dismiss (session default)`, JSON `dialog`). It works with `--chrome-ws-url` too: bdg always answered the dialogs of the attached session page, now as chosen
- `--mobile` emulates a phone for the session: a mobile viewport (390x844 unless `--viewport` gives one) at pixel ratio 3 with mobile layout (meta viewport honoured, overlay scrollbars, so `100vw` fits and the layout is the full width), touch (`pointer: coarse`, `navigator.maxTouchPoints` 5) and an Android Chrome user agent with mobile client hints. Use it for responsive checks instead of a narrow desktop window, whose classic scrollbar takes ~15px (a 375px viewport lays out at 360). `bdg status` shows `(emulated 390x844, phone)`.
- `bdg page emulate --viewport <WxH> --color-scheme light|dark` changes either mid-session (`--mobile` turns phone emulation on; a `--viewport` without it, or `--reset`, turns it off), the same way (no reload: the page re-lays out and media queries re-evaluate), and `--reset` goes back to the browser window and the system setting. It prints what is emulated and the layout viewport the page now has (`Layout: 885x700 (without scrollbars)`; JSON `{ emulated: { viewport?, colorScheme? }, viewport?, colorScheme? }`); screenshots and `bdg status` follow the change. Nothing to change, or an invalid value, exits 81
- `bdg status` shows the viewport and color scheme the page renders with (`Viewport: 1265×800 (emulated 1280x800)`, the layout viewport without the scrollbar; `Color scheme: prefers-color-scheme: dark (from the system setting)`, the media preference the page sees, not the theme it renders); JSON has them in `pageState` (and the start options as `viewport` / `colorScheme`)
- `CHROME_PATH` sets the browser binary bdg launches instead of the installed Chrome. Microsoft Edge is tested (on macOS: `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`); other Chromium-based browsers (Brave, Chromium) should work the same way. A path that does not exist, is a directory or is not executable exits 100 before anything is launched. Output still calls the browser "Chrome". Firefox and Safari do not implement CDP and are not supported

A URL that fails to load fails with exit code 80 and `Could not load <url>: net::…` (`--json`: `success: false`, `exitCode: 80`), and leaves no session behind (#860): any Chrome network error that ends on Chrome's error page (DNS failure, connection refused or reset, TLS errors such as `ERR_SSL_PROTOCOL_ERROR`, `ERR_TOO_MANY_REDIRECTS`, `ERR_UNSAFE_REDIRECT` for a redirect to `chrome://` or `about:blank`, `ERR_BLOCKED_BY_CLIENT`, a missing file, ...), and a main document cut off after it arrived (`ERR_CONTENT_LENGTH_MISMATCH`, read from its failed request; needs network telemetry). Three errors still leave a page and keep the start: `ERR_HTTP_RESPONSE_CODE_FAILURE` (an HTTP error status with an empty body: the session starts and warns about the status), `ERR_ABORTED` (a download, or a 204 that keeps the previous page; a redirect to a scheme Chrome refuses to load, such as `myapp://callback`, `javascript:` or `view-source:`, also arrives as `ERR_ABORTED` but fails with exit 80 and `Could not load <url> (redirected to myapp://callback): net::ERR_ABORTED`, suggesting `bdg network list` to see the redirect; `page reload` too, when the server now redirects there, #890) and `ERR_CERT_*`: Chrome's certificate warning, which start, `page navigate`/`reload`, `dom wait --load` and `attach` report with exit 0 and one `⚠ Chrome shows a certificate warning for <url>: net::ERR_CERT_…` line instead of `✓` (the URL is the real one, not `chrome-error://chromewebdata/`; `--json`: `data.certificateWarning: { url, errorText }` and the same text in `warnings`; `console` shows the same note). A page that loads with an HTTP error still starts the session and warns about the status. `bdg page navigate` and `page reload` fail the same way (80), and so does `bdg dom wait --load` when the page it waited on is Chrome's error page. `bdg attach` to a tab that already shows Chrome's error page attaches (exit 0) with `⚠ Page failed to load: <url>: net::…` (JSON `data.failedLoad: { url, errorText }` and the same text in `warnings`). After a failed load, `bdg console` says `Page failed to load: <url>: net::…` instead of `No errors or warnings found` (JSON `data.failedLoad`, or `data.certificateWarning` for Chrome's certificate warning), until another document loads. `page back`/`forward` onto Chrome's error page still exit 0.

When a start fails after it launched the session's daemon and the daemon reported the failure (an attach refusal, Chrome that cannot be launched, a URL that cannot be loaded), the daemon exits, and `bdg` returns the error only once it is gone (waiting up to 3 s), so a `bdg sessions` or another start right after it does not see the session as still starting. A timeout or an unexpected error does not wait (the daemon may still be starting the session). When the daemon is still running after the wait, the error says so (`The daemon (PID 4242) was still shutting down after 3s; check with bdg sessions, or end it with bdg cleanup --force`), and the JSON error has `daemonStillRunning: true`, `daemonPid` and the commands in `suggestion` (after any suggestion the error already had).

Ctrl-C (or SIGTERM) on `bdg <url>` at any moment cancels the start. The command exits with 130 (143 for SIGTERM), with the error envelope under `--json` like any interrupted command, and only once the session's daemon and Chrome are gone (it waits up to 3 s), so a `bdg status` or another start right after it sees no session. This takes well under a second at any moment of the start, also while the page has not answered yet (a slow or hung server): the pending navigation is cancelled, not waited for. That also holds when the start had already succeeded but not been reported yet. A second Ctrl-C exits at once. `bdg stop` from another terminal during a start ends it with exit 90. If the start command is killed without a chance to clean up (SIGKILL), the daemon notices the closed connection and tears the session down; while it does, `status` shows the session ending and a new start waits for it.

A page that has not finished loading when the start returns (the start waits about 2 s; e.g. a script whose server never answers) still starts the session (exit 0) with a warning naming up to 3 requests it waits on, load-blocking ones (scripts, styles, images, frames) first:

```text
⚠ The page is still loading (document.readyState: loading); waiting on: GET code.jquery.com/ui/1.13.2/jquery-ui.js (pending 2s). Elements may be missing until it finishes: bdg dom wait <selector> waits for one
```

JSON adds `data.loading: { readyState, pending: [{ method, url, resourceType?, pendingMs }], pendingCount }` (absent once the document is complete). `bdg page navigate`/`reload`/`back`/`forward` report the same (`⚠` line, `data.loading`). While the page is still loading, "not found" errors (`dom query`, `get`, `layout`, `click`, `fill` and the other actions, `eval --frame`) and `dom frames` say so and suggest `bdg dom wait` (one extra `document.readyState` check, only when something was not found; `dom frames` checks every time: `No iframes yet; the page is still loading, so the list may be incomplete (bdg dom wait --load)`, or a note under a list, and its JSON has `data.readyState` until the page is complete).

### Check session status
```bash
bdg status                      # Basic status information
bdg status --verbose            # Include the Chrome executable, mode and profile
bdg status --json               # JSON output
bdg status --include-sensitive  # URL tokens as captured (user:pass@ still removed), with a warning
bdg page info                   # Just the URL and title of the session page (--json: data.url, data.title); --include-sensitive as for status
```

The first line of `bdg status` is `Session active: <url> — <title>`; the sections below it (process, target, activity, collectors) follow. `page info`, `status` and `peek --json` (`target`) read the page's URL (with its fragment, masked like any URL) and title from Chrome each time they run, so a title a script set a moment ago shows. Human `peek` starts with `Page: <url> — <title>` under its `PREVIEW` line (`peek --json` has them in `target`).

**Loading state.** Until the page has finished loading (`document.readyState` not `complete`, e.g. `loading`: a script or resource the parser waits for is slow or never answers), `bdg status` (under its first line) and `bdg peek` (under `Page:`) print `⚠ The page is still loading (document.readyState: loading); waiting on: GET …/app.js (pending 30s), …` as `page navigate` and the start do; JSON has `loading: { readyState, pending, pendingCount }` in `pageState` (`status`) and `target` (`peek`), absent once the page has loaded. The page is asked each time the command runs, for at most 1 s alongside the title read; a page that does not answer (its main thread busy in a long script, a crashed page) shows no loading line.

**Page URLs are shown without credentials** (#623), in every command and in `daemon.log`: `user:pass@` is removed whole, and query and fragment parameters with a [secret field name](#secret-field-names) or named `code`, `sig` or `key` (`token`, `access_token`, `id_token`, `code`, `password`, `cc-number`…) are shown as `••••`, human and `--json` (the `url` fields keep their names; the rest of the URL stays byte for byte): `http://bob:hunter2@app.test/cb?code=abc&state=ok#id_token=eyJ…` is shown as `http://app.test/cb?code=••••&state=ok#id_token=••••`. `status`, `sessions`, `page info`, `page tabs`, `network list` and `peek` take `--include-sensitive`, which shows the query and fragment tokens with a warning (`Warning: Output includes credentials (--include-sensitive): share it with care`; `warnings` in the `--json` envelope); `user:pass@` is never shown. The start output (`Target:`, JSON `targetUrl`), `page navigate|reload|back|forward`, `page switch`, `page close`, action results (`Page: navigated to …`, `triggeredRequests`, `opened`, `Tab closed: …`), `dom form` (`action`), `dom a11y tree` (the root `url`), `dom frames` (and the `frame` field of frame-scoped results), start errors (`Could not load …`, `Invalid URL format: '…'`, `URL appears truncated`, the `bdg added http://` hint, also for a URL that does not parse, such as a scheme-less `user:pass@host:abc`; #757), `status` while a start is under way (`starting.url`) and `daemon.log` are always masked and have no `--include-sensitive`: `bdg network details <id> --include-sensitive` has the full request URL. Page content is shown as written: link `href`s in `dom query` and `dom get --raw`, inline scripts and HTML bodies are not masked, only the page and request URLs bdg itself reports.

When the page's renderer crashes (out of memory, a Chrome bug, a killed renderer process), the session stays up but the page cannot answer. `bdg status`, `bdg peek`, `bdg console` and `bdg network list` then start with `⚠ The page crashed at 18:42:10 (renderer gone); bdg page reload brings it back` (JSON `pageState.crashedAt`, `pageCrashedAt` in `peek`, `console` and `network list --json`); `console --follow` and `network list --follow` print it once when the page crashes (JSON: a line with `pageCrashedAt`). Commands that need the page fail at once with exit 107 (`PAGE_CRASHED`) and the same way back, as do commands that were waiting on the page when it crashed. `status`, `peek`, `console`, `network`, `details`, `page reload`/`navigate`/`back`/`forward` and `bdg cdp` methods the browser answers (`Page.reload`, `Page.navigate`, `Target.*`, `Browser.*`, `Network.*` except response bodies, `Storage.*`) keep working. Reloading or navigating brings the page back.

### Tabs and popups

An action that opens a tab or window says so: `Opened: popup http://localhost:3000/authorize (bdg page switch 1)` (JSON `opened: [{ url, targetId, kind, index }]`). `kind` is `popup` for a page that can reach its opener through `window.opener` (`window.open()` without `noopener`: OAuth, SSO and payment windows that report back and close themselves) and `tab` for one that cannot (`target=_blank` links, `noopener`). The URL is the page's when the action returned (`about:blank` for a window still loading its first page); `index` is absent for one that already closed again. `page tabs --json` has the same `kind` for each tab, and `(opened by N)` (JSON `openedBy`) only for popups: a `noopener` tab cannot reach the page that opened it.

```bash
bdg page tabs                   # Tabs (2): * [0] Shop  http://localhost:3000/
                                #             [1] Sign in  http://localhost:3000/authorize?code=•••• (opened by 0)
bdg page tabs --include-sensitive   # URL tokens as captured (user:pass@ still removed), with a warning
bdg page switch 1               # By 0-based index, target id or a part of the URL (bdg page switch authorize)
bdg page close [target]         # Close a tab (index, target id, URL part, url:<part>); without one the session tab (the session moves to its opener first)
```

`bdg page switch` makes another tab the session tab: `page info`, `dom` commands and actions, `eval`, screenshots, `bdg cdp` (and `--listen` buffers) act on it, and network, console and dialog telemetry record it from then on. On the first switch to a tab, the console messages it logged before (a popup's load errors) are listed too, as Chrome keeps them; on a return to a tab the session was on before, what it logged meanwhile is not. Its earlier requests are not recorded, nor are the old tab's in-flight requests (also when the switch fails and the session stays on the old tab). After a switch, `bdg network list`, `bdg peek` and (when messages are missing) `bdg console` end with `Switched to tab 1 at 18:02:11 (http://localhost:3000/authorize); its earlier requests are not recorded` (JSON `tabSwitch: { at, tab, consoleReplayed }`); entries before that time are the previous tab's, as entries carry no tab field. Chrome Issues (`bdg console`'s Issues block) are the new tab's page's, as after a navigation. Viewport and color scheme emulation is applied to it, and the tab is brought to the front. Indices are the ones `page tabs` shows, in the order bdg first saw each tab (the session's first); they shift when a tab before it closes. A target that is all digits is always an index: to match a URL part such as a port or a year, write `url:8080` (or give the target id from `page tabs --json`). A URL part matching several tabs exits 81 with them listed, an index out of range exits 81, and a part no tab URL contains exits 83 with the open tabs and the closest URL part (`Did you mean: bdg page switch popup?`).

When the session tab closes (a popup calling `window.close()`, or a tab closed by hand), the session moves to the tab that opened it, else to the tab it was on before, and the next action result says so: `Tab closed: http://localhost:3000/authorize; now on tab 0: http://localhost:3000/` (JSON `tabClosed` and `switchedTo`); an action whose own tab closed while it ran succeeds with that report. When the tab closed on its own (a timer, a script) and no action reported it, the next command of any kind reports it once: the same line on stderr and top-level `tabClosed` and `switchedTo` in the `--json` envelope (`bdg status` leaves it for the next command). Read-only commands (`dom query`, `page info`, `eval`, …) still run on the tab the session is on now. The first action (`dom click`, `fill`, `submit`, `press-key`, `hover`, `scroll`, `page navigate`/`reload`/`back`/`forward`) is not run but exits 90 (`RESOURCE_CONFLICT`) naming the move, since it was meant for the tab that closed; run it again to act on the current tab. A `page switch` or `page close` (one that succeeds) counts as choosing the tab: no action is refused after it. It does not count as reporting the move, so if no command reported it yet, its own output carries the notice (the line and `tabClosed`/`switchedTo`), like any other command's. When the closed tab has neither an open opener nor a tab the session was on before it (e.g. the tab the session started on, before any switch), the session ends as before. `bdg page close` of the session tab moves to its opener, the tab used before it or another tab first, and refuses (exit 81) the only tab: use `bdg stop`.

Ctrl-C (or SIGTERM) during `bdg page switch` waits for the switch to finish, then exits 130 (143), with the error envelope under `--json` like any interrupted command, saying whether the session moved: `Interrupted (Ctrl-C), but the switch completed: now on tab 1: …`, or `…; the session did not switch`. If no answer comes (the request times out or the daemon goes away), it still exits 130 and says it is not known whether the session switched; `bdg page tabs` shows the session tab (`*`). A second Ctrl-C exits at once, without knowing.

If Chrome refuses target discovery, `bdg status` says `Tabs: ⚠ Tabs are not tracked: …` (JSON `activity.tabsWarning`), actions report no `opened`, and `page tabs|switch|close` exit 101 with the reason. With `--chrome-ws-url`, `page tabs` lists every tab of that Chrome, and switching connects to the other tab's page WebSocket on the same host and port, so it works only where the endpoint serves page WebSockets (`/devtools/page/<id>`; Chrome's "allow remote debugging" toggle mode, which serves only the browser WebSocket, cannot switch). A tab another bdg session drives is refused (exit 90).

### Stop the session
```bash
bdg stop                        # Stop session (closes Chrome launched by bdg)
```
`bdg stop` returns once the session's daemon has exited (waiting up to 3 s), so a `bdg sessions` or a new start right after it no longer sees the session. When the daemon is still running after the wait, a warning says so (`The daemon (PID 4242) was still shutting down after 3s; check with bdg sessions, or end it with bdg cleanup --force`; JSON `data.warnings`), and the exit code stays 0. A navigation that still waits for the server, whoever started it (a link click, a form, a script, `page navigate --no-wait`), is cancelled first (`Page.stopLoading`), so the stop does not wait for the page (about 31 s before, #946); without one the stop is unchanged; on an attach session this cancels the pending load in your Chrome too, and the tab stays usable.

### Multiple sessions
Several agents on one machine can each run their own session: a named session has its own daemon, Chrome, profile, CDP port and files.

```bash
bdg localhost:3000 --session agent-1        # Start a named session
BDG_SESSION=agent-2 bdg localhost:5173      # Same, via environment
bdg --session agent-1 peek                  # --session goes before or after the subcommand
bdg eval "document.title" --session agent-1
BDG_SESSION=agent-2 bdg status              # Status shows the session name and its port
bdg sessions                                # List sessions (name, state, port, PID, URL), incl. crashed ones
bdg sessions --include-sensitive            # URL tokens as captured (user:pass@ still removed), with a warning
bdg stop --session agent-1                  # Stops agent-1 only
bdg cleanup --session agent-2               # Cleans up agent-2 only
bdg cleanup --session agent-2 --purge       # ... and deletes its directory (Chrome profile, logs)
```

- **Selection**: `--session <name>` (accepted by every command) wins over `BDG_SESSION`; without either, commands use the default session as before. Names are 1-40 letters, digits, `-` or `_`, starting with a letter or digit, so `--session --json` is an error instead of a session named `--json` (exit 81 otherwise)
- **Case**: names are case-insensitive and stored lower-cased: `--session ALPHA` is the session `alpha` (same directory, listed and shown as `alpha`) on every file system
- **Second start**: `bdg <url>` while the session runs exits 84 (`Session already running`); its first suggestion is `Open it in this session: bdg page navigate <url>` with the URL as given and shell-quoted when needed (a URL with credentials or secret-named parameters is never printed, not even masked, since a masked URL would load a different page: the line reads `bdg page navigate <the URL you gave> (secrets in it are not shown here)`), in human output and in the `--json` error's `suggestion`; `bdg attach <tab>` gets no such line (it opens no URL)
- **Hints**: the hints, suggestions and errors of a named session carry `--session <name>` (`bdg stop --session agent-1`, `No active session "agent-1"`), so copying them never acts on the default session
- **Directories**: a named session lives in `~/.bdg/sessions/<name>/`. `BDG_SESSION_DIR` moves the base directory: the default session uses `$BDG_SESSION_DIR` itself (unchanged) and named sessions `$BDG_SESSION_DIR/sessions/<name>/`. The daemon socket path (`<dir>/daemon.sock`) must fit the OS limit for Unix sockets with room for a temporary `.<pid>` suffix: at most 95 bytes on macOS, 99 on Linux. A longer path is refused with exit 81, for the default session too; the error blames the directory when even a one-letter name would not fit, and the name otherwise. A directory that cannot be created or written is refused before anything starts: exit 103 when the path goes through a file or a pseudo-filesystem (`/proc`, `/sys`), 82 when its nearest existing directory is not writable
- **Permissions**: session directories are created `0700` and `daemon.log` `0600`. A session directory, or one between it and the base directory, that is a symlink, owned by another user or writable by others (including a shared sticky directory such as `/tmp` itself) is refused with exit 103 by `bdg <url>` and by every command that connects to the daemon; `bdg sessions` lists it as `untrusted`. Your own directory that others can only read, or your group can write (an older `~/.bdg` created `0755`, or `0775` under umask 002), is accepted: `~/.bdg`, `sessions/` and named session directories are tightened to `0700`, a base directory chosen with `BDG_SESSION_DIR` is left as it is. The base directory may be a symlink (dotfiles, another disk) when its target passes the same check; `sessions/` and named session directories may not. A directory owned by another uid (a bind mount, `sudo -E` keeping your `HOME`) is refused. A symlink in place of `daemon.log` is refused, not followed
- **Removing a session**: a stopped named session keeps its directory (Chrome profile of ~60 MB, logs, `port.txt`) for its next start. `bdg cleanup --session <name> --purge` deletes it (add `--force` to stop a running one first); `--purge` needs `--session`, and keeps the directory (exit 90) if the daemon still answers, cleanup reported a problem, or the session's Chrome has not exited after cleanup
- **Ports**: without `--port`, a named session takes the first free port from 9223 upwards that no other running session has claimed (9222 is left to the default session), and keeps it in its `port.txt` for the next start. Sessions starting at the same time never pick the same port, also across different `BDG_SESSION_DIR`s (claims and the selection lock live in a per-user directory under the OS temp directory). bdg only connects to the Chrome it launched: if another process answers on the port, an automatically chosen port is replaced (up to 3 tries) and an explicit `--port` fails with exit 100. The default session keeps choosing from 9222
- **Independence**: `stop`, `cleanup` and every other command act on the selected session only; `bdg cleanup` without `--session` cleans the default session, as before
- **Crashed sessions**: `bdg sessions` also lists sessions whose daemon died: `crashed` while the Chrome bdg launched for them still runs (JSON has its `chromePid`), `stale` when only their files are left (a daemon that still runs after closing its socket is `ending`). Both come with the command that cleans them up (`cleanup` in JSON, e.g. `bdg cleanup --session p3`). A session that ended without `bdg stop` (its Chrome crashed or was closed, its page was closed, bdg lost its connection to a Chrome that still ran, or `--stop-after` was reached) is listed as `ended`, with why and when under the table (`p3 ended at 18:42:10: Chrome crashed or was closed`; JSON `endReason`: `crash`, `closed`, `disconnected` or `timeout`, and `endedAt` in epoch ms). For `disconnected` the line says why the connection was lost (`bdg lost its connection to Chrome (Chrome stopped answering pings); a Chrome bdg launched was closed with the session`: an attached Chrome is left running) and JSON adds `endCause`: `no-pong` (Chrome stopped answering pings, e.g. it froze; noticed within 90 s), `message-too-large` (a CDP message over about 512 MiB) or `socket-error` (the error is in `daemon.log`). With `--chrome-ws-url` bdg cannot check whether the attached Chrome still runs, so a socket error there is reported as `crash`; missed pongs and an oversized message are `disconnected` in both modes. `bdg status` without a session says the same (`The last session ended at …`; JSON `lastSession` with `reason`, `cause` and `endedAt`), until the session starts again or `bdg cleanup` clears it. A directory made by an earlier build whose name differs only in case (`ALPHA`) is listed as the session `--session alpha` reaches when that is the same directory (case-insensitive file systems), with the usual `bdg cleanup --session alpha`; directories `--session` cannot reach (`--json`, or `ALPHA` on a case-sensitive file system) are listed as `stale` with an `rm -rf <path>` to remove them by hand
- **`bdg attach [tab] [--user-data-dir <dir> | --chrome-ws-url <port | http://host:port | ws://host:port/devtools/browser/<id>>] [--stop-after <seconds>] [--dialog accept|dismiss] [-q] [--json]`**: start a session on a tab of a running Chrome *as it is*. **Dialogs:** an attach session dismisses JavaScript dialogs by default (`bdg <url>` accepts): it drives your own browser, where an accepted `confirm()` can submit or delete real data. The page gets `false`/`null` and the result says `confirm() dismissed`; `--dialog accept` restores accepting, a DOM action's own `--dialog` still wins, `bdg status` always shows the default, and `beforeunload` never blocks navigation. **Finding the Chrome:** without `--chrome-ws-url`, bdg reads the `DevToolsActivePort` file of Chrome stable's default profile (macOS `~/Library/Application Support/Google/Chrome`, Linux `$CHROME_CONFIG_HOME` or `$XDG_CONFIG_HOME` or `~/.config`, then `google-chrome`, Windows `%LOCALAPPDATA%\Google\Chrome\User Data`), or of `--user-data-dir <dir>` (Chrome Canary, Edge, Brave or any Chromium profile). Chrome writes that file when remote debugging is enabled at `chrome://inspect/#remote-debugging` (Chrome 144+, your everyday Chrome, no restart) or when it was started with `--remote-debugging-port=0`. Its port and browser path give the browser WebSocket URL directly (no HTTP: `/json` answers 404 in that mode). Chrome then asks "Allow remote debugging?" for each connection; bdg opens exactly one per command (one to list, one for the whole session) and never retries it. The prompt declined exits 82 ("Chrome refused the connection: the remote debugging prompt was declined"); unanswered after 30 s exits 102 (Ctrl-C while it waits exits 130 and leaves no session). No `DevToolsActivePort` file, an unreadable one, or one whose port nothing listens on any more (remote debugging turned off, Chrome closed) exits 83 naming the file, with the way to enable it. `--chrome-ws-url` and `--user-data-dir` together exit 81. **Hosted browsers:** `bdg attach --chrome-ws-url` also accepts a provider-issued `wss://` browser endpoint outside `/devtools/`. The path and query go directly to the gateway without HTTP discovery. Different routes or queries on the same host identify different sessions. Status shows only the gateway origin. Keep the URL private. The navigation command still requires a standard DevTools endpoint. **Choosing the tab:** Without `tab` it lists the page tabs (`[0] title — url`, 0-based, titles and URLs over 80 characters cut; JSON `data.tabs: [{ index, targetId, title, url }]`) and exits without starting a session. With `tab` (an index from that list: a number is always an index, so a tab titled `2024` is chosen by another part of its title or URL; or a case-insensitive substring of the URL or title; an empty pattern exits 81) it attaches to that tab: no navigation and no reload, so the page keeps its state; console messages, exceptions and `Log` entries the page produced earlier are replayed into the session; network requests made before the attach are not available (the start output says so; JSON `data.attached: true`). No match exits 83 with the tab list, several matches 81 with the candidates (use an index), an index out of range 81. The session uses **one WebSocket to the browser endpoint** (with `--chrome-ws-url`, a port or HTTP endpoint is resolved once through `/json/version`, then nothing uses HTTP): tabs come from `Target.getTargets`, the tab is attached with `Target.attachToTarget({ flatten: true })`, and downloads are followed over the same connection without changing where your browser saves them (`Browser.setDownloadBehavior` `default` with events on, turned off again when the session ends); only downloads started by the attached tab's frames are recorded (cross-site iframes included), not those of your other tabs. Not recorded: downloads of popups or tabs the attached tab opens (`window.open`, `target=_blank`: other targets), download events without a frame id, and any download of a tab in a non-default browser context (incognito), which gets no download events. `dom screenshot` of an attached tab Chrome does not render (a background tab) exits 85 within 2 s (bdg asks the tab for an animation frame first) ("The attached tab is not rendering (in the background, or busy)": headless Linux Chrome never renders a background tab, so the capture would hang; a page whose main thread is busy for over 2 s gets the same answer); bring the tab to the front yourself or wait until the page is idle, bdg never changes your browser's focus. When the attached tab closes the session ends `closed`; when the whole Chrome goes away it ends `crash` or `disconnected` (bdg asks the browser whether the tab is still listed). `bdg status` shows `Chrome: external, attached to one tab` (JSON `attached: true`). `bdg stop` only detaches: the tab and Chrome stay as they are. The session stays on its tab: `page switch` exits 81, and when the tab closes the session ends (`closed`). A tab another bdg session drives is refused (90). `bdg <url> --chrome-ws-url` keeps its behavior (it navigates)
- **Attaching**: `--chrome-ws-url` refuses (exit 90) a Chrome that another running bdg session launched (stopping that session would close it), and a tab another session is attached to; another tab of a shared Chrome can be attached with its page URL from `/json/list`. Sessions of this base directory are checked, and sessions of other `BDG_SESSION_DIR`s that claimed a port

### Save and load auth state
A session's Chrome profile keeps persistent cookies and localStorage across `bdg stop`, but not session cookies (no `Expires`, used by most server-side login frameworks) or sessionStorage, so a stop usually logs the page out. Save the state while logged in and load it into the next session, a named one, or another machine. Counts are of the origins in the file, empty ones included (`storage of 1 origin (empty)` when none holds items):

```bash
bdg state save login.json                       # ✓ Saved 3 cookies, storage of 2 origins to /abs/login.json
bdg state save login.json --origin https://auth.example.com   # Only these origins' storage (repeatable)
bdg stop
bdg localhost:3000/admin --state login.json     # Restored before the first navigation: State: loaded 3 cookies, storage of 2 origins
bdg --session other state load login.json       # Into a running session, then reload (--no-reload to skip)
```

- **File**: JSON `{ version: 1, savedAt, cookies, origins: [{ origin, localStorage, sessionStorage }] }`. `cookies` is `Network.getAllCookies` (every site, session and HttpOnly cookies included). The file holds secrets: it is written `0600` through a temp file renamed over the target, also over an existing file of another mode (the old inode is replaced). A symlink to a regular file is written through: the link stays and the file it points to becomes the `0600` state file. Only your own symlink is written through, and only one hop: a symlink owned by another user, a symlink to another symlink, a FIFO, device, socket or dangling symlink is refused with exit 81, never replaced. A missing parent directory is created (`0755` under the usual umask). Keep it out of version control
- **Output**: human output and `--json` give counts and origins (`{ file, cookies, origins: [{ origin, localStorage, sessionStorage }], skipped? }`), never values
- **Which origins**: by default every origin of the page and its same-site iframes. Storage of a cross-site iframe is partitioned under the top-level site and is listed as `skipped` (`partitioned`). `--origin` names origins instead; one the page has no frame of exits 83 (storage is read through a frame of its origin), and no file is written
- **Loading at start** (`--state`): cookies are set, then each saved origin gets a blank document in the session tab (served by Fetch interception: nothing reaches the server and no page script runs; service workers are bypassed) to write its storage, then the tab goes back to `about:blank` with its history cleared, all before the collectors start and the target loads. Every saved origin is restored, and sessionStorage carries over to the target because it belongs to the tab. JSON `data.state` has the counts. An `http://` origin Chrome loads over https (HSTS, HTTPS-First) is skipped (`skipped: upgraded-to-https`, its storage would be another origin's) instead of failing the start. `--state` with `--chrome-ws-url` exits 81 before attaching, since it would walk your own tab through the saved origins and clear its history: attach, then run `bdg state load <file>`
- **Loading mid-session** (`state load`): cookies are set; storage is written for the saved origins the page has frames of, others are listed as `skipped` (`not-on-page`; start with `--state` to restore them). Then the page reloads (JSON `reload: { url, title, status }`) unless `--no-reload`. With `--chrome-ws-url` it writes the cookies and storage into the attached browser's own profile and reloads your tab (unless `--no-reload`)
- Storage items are added to what is there (keys in the file win); expired cookies are skipped
- A file that does not exist exits 83 (`RESOURCE_NOT_FOUND`) with a suggestion. An unreadable file, a FIFO or other non-regular file, a file over 50 MiB, invalid JSON, a missing or other `version`, or a bad cookie or origin field exits 81 with a suggestion (the field is named, its value never shown), before a session is started

## Live Monitoring

### Preview collected data
```bash
bdg peek                        # Last 10 items (compact format)
bdg peek --last 50              # Show the newest 50 items
bdg peek --network              # Show only network requests
bdg peek --console              # Show only console messages
bdg peek --type Document        # Filter by resource type (Document requests only)
bdg peek --type XHR,Fetch       # Multiple types (XHR or Fetch requests)
bdg peek --json                 # JSON output
bdg peek --verbose              # Verbose output (full URLs, resource types)
bdg peek --full                 # Console message texts whole
bdg peek --include-sensitive    # URL tokens as captured (user:pass@ still removed), with a warning
```

Page and request URLs are shown without `user:pass@` and with credential parameters as `••••` (see [Check session status](#check-session-status)); `--include-sensitive` shows the parameters. `peek` console lines end with the source in parentheses (`(app.js:12:5)`, `(http://…/missing.png)` for a failed load, `(bdg-eval:1:9)` for a `eval` script), as `bdg console` shows it, so two errors with the same text can be told apart.

Console message texts are cut like `bdg console --list` cuts them: at 200 characters followed by `… N more chars (use --full)` (the compact view also at 2 lines). In `--json` a text over 10000 characters is cut with `truncatedFrom` (its original length). `--full` prints them whole.

**Resource Type Filtering:**
The `--type` flag filters network requests by CDP resource type. Case-insensitive, comma-separated.

Valid types: `Document`, `Stylesheet`, `Image`, `Media`, `Font`, `Script`, `TextTrack`, `XHR`, `Fetch`, `Prefetch`, `EventSource`, `WebSocket`, `Manifest`, `SignedExchange`, `Ping`, `CSPViolationReport`, `Preflight`, `FedCM`, `Other`

**Examples:**
```bash
# Debug CSP headers on main HTML document
bdg peek --type Document --verbose

# Monitor AJAX requests only
bdg peek --type XHR,Fetch --follow

# Show all script loads
bdg peek --type Script --last 100
```

**Timestamp:** `data.timestamp` in `peek --json` (and in every `peek --follow --json` line) is when the snapshot was taken, an ISO time, the same instant as the human `Updated:` line. It used to be the session start (changed meaning of an existing field); the session's age is `data.duration` (ms), so the start is exactly `timestamp` minus `duration`.

**Pages:** `peek` shows the session's latest requests and console messages across page loads (unlike `bdg console`, which shows the current page). Those of an earlier page load, or of another tab before a `bdg page switch`, are marked: `ERROR (previous page) Failed to load resource: …` and `[12] [CSS] 404 GET …/old.css (previous page)`; in JSON they have `previousPage: true`, and `data.currentNavigationId` is the current page's `navigationId`. While Fetch interception is on (`bdg cdp Fetch.enable` without `Fetch.disable` since), pending requests get `⚠ Pending requests possibly paused by Fetch interception: bdg cdp --events Fetch.requestPaused` (JSON `fetchInterception: true`).

**Note:** `peek` shows network and console data. For the page structure use `bdg dom a11y tree` (accessibility tree) or `bdg dom query`.

### Continuous monitoring
```bash
bdg peek --follow                     # Live updates every second (like tail -f)
bdg peek --follow --last 50           # Show the newest 50 items
bdg peek --follow --console           # Show only console messages
bdg peek --follow --type XHR,Fetch    # Only API requests
bdg peek --follow --interval 2000     # Custom update interval (100-60000 ms)
bdg peek --follow --verbose           # Verbose output (full URLs, resource and MIME types)
```

`--interval` without `--follow` exits 81.

Follow modes (`peek --follow`, `console --follow`, `network list --follow`, `dom screenshot --follow`):
- Ctrl-C exits 130 and SIGTERM 143, as shells expect, after the mode's stop line on stderr (`Stopped following preview`, `Captured 4 frames`). No `Interrupted` envelope is printed, with `--json` either: each NDJSON line is already a whole envelope.
- With `--json` they print one whole `BdgResponse` envelope per update, one per line (NDJSON), so a script can parse each line as it comes. The `success` of a line describes that snapshot, not the exit code of the run: the stream ends with 130 / 143 and no final envelope, so a last line with `success: true` followed by exit 130 / 143 is expected (#896); only the exit codes of a stream that ends by itself (83, 81) match an error envelope.
- `console --follow --json` is the exception since 1.0: it prints records, not envelopes (the `--ndjson` records, one per line; see `console` below). Only `console --follow --json-batches` still prints envelopes, until 1.1.
- `peek --json --follow` prints an envelope every refresh; `network list --follow --json` and `console --follow --json-batches` only when something new arrived. Their first line carries the backlog (`--last`; default 10 for `peek`, 100 for `console` and `network list`). `dom screenshot --follow` prints one envelope per frame and has no backlog.
- `console --follow` prints what a page logged before a navigation took it away (the four errors a click logged and the reload that followed), then a `── Next page: <url> (navigation #N) ──` separator (the URL as every output shows it: no `user:pass@`, query and fragment tokens masked unless `--include-sensitive`), then the new page's lines, each message once, also when the session drops old messages meanwhile; `--level` applies to all of them. The backlog at start is the current page's (`--page all`: every page's).
- They stop with exit 83 when the session they follow ends (`The session ended; stopped following`), so a follower running in the background finds out.
- Other failures (a busy page, a timeout) are retried: reported once in text, and as one error line per refresh with `--json`.

### Get full details
```bash
bdg network details <requestId>     # Full request/response; response body cut at 20000 characters
bdg network details <id> --body     # Only the response body, whole and raw (pipe it: | jq .)
bdg network details <id> --no-body  # Headers and timing, no response body
bdg network details <id> --body-max 2000   # Cut the body at 2000 characters (0 = whole)
bdg network details <id> --include-sensitive   # Credentials as captured (masked as •••• by default)
bdg console details <index>         # Full console message with args
```

`console details` takes `--json` only: `--include-sensitive` and the body options are for `network details` (`--include-sensitive` on a console message exits 81).

**Credentials are masked by default** in `network details` and `network headers`, human and `--json`: each value becomes `••••`, field and header names and the JSON shape stay, and everything else stays as captured, so the output is still good for debugging:

```text
Authorization: Bearer ••••
Cookie: pre=••••; sid=••••
Set-Cookie: sid=••••; Path=/; HttpOnly
Referer: https://app.example.com/cb?code=••••&state=ok
user=tom&password=••••
{"access_token":"••••","expires_in":3600}
```

What is masked is what the default HAR export redacts (see `network har` below; same rules, `••••` instead of `[redacted]`): `Cookie` and `Set-Cookie` values (cookie names and attributes kept), `Authorization` and `Proxy-Authorization` (scheme kept), API key, token, CSRF and session headers and headers named like a secret field (`X-Password`, `Sid`, `Cookie2`); `user:pass@` and credential query and fragment parameters in the request URL, the redirect URL and `Location`, `Referer`, `:path`, `Content-Location`, `Refresh` and `Link` headers; a JWT in any header; fields with a [secret field name](#secret-field-names) in urlencoded, JSON (any depth) and multipart request bodies, JSON response bodies and WebSocket messages; in an HTML response body (`text/html`, `application/xhtml+xml`) the `value` of an `<input>` that is `type=password` or `type=hidden` or whose `name`, `id` or `autocomplete` is a secret field name, and the text of such a `<textarea>` (the rest of the HTML, inline scripts included, stays as captured: a token in a `<script>` literal is shown); a token-shaped credential after `Bearer`/`Basic` (any case, same line) in plain-text WebSocket messages (`Basic information` is prose and stays); any JWT. The output says when something was masked: a last line `Credentials shown as •••• (--include-sensitive shows them)` (with `--body`, on stderr) and `masked: true` in `--json` `data`. `--include-sensitive` shows every value as captured, with a warning (`Warning: Output includes credentials (--include-sensitive): share it with care`; `warnings` in the `--json` envelope). With `--body` the masked body is the one printed and cut (`bodyLength` counts it), and `masked: true` and the note appear only when the body itself had a credential. `Size`, `decodedBodyLength`, `encodedDataLength` and the `Content-Length` header describe the captured body, not the masked one. Not masked: inline scripts and everything else of an HTML body but its secret form-control values, and `network cookies`. Page URLs in `network list`, `peek`, `status`, `sessions`, `page info` and `page tabs` follow the same URL rule (see [Check session status](#check-session-status)), with their own `--include-sensitive`.

The response body is cut at 20000 characters by default, in text (`… 594000 more characters (full body: bdg network details <id> --body)`) and in `--json` (`bodyTruncated: true` and `bodyLength`, the whole length, on the item), so a large HTML document stays near 25 KB instead of hundreds. `--body-max <chars>` changes the cap (0 keeps the whole body); base64 bodies are cut on a whole 4-character group. `--no-body` leaves the response body out of both outputs (the request body and `bodyNotCaptured` stay). `--body` prints only the response body, whole, for piping: no newline is added, and control characters are escaped only when stdout is a terminal; a binary body comes base64-encoded (`base64 -d` decodes it; a hint on stderr says so), and `--json` gives `data: { type: "network-body", requestId, body, bodyLength, base64Encoded?, bodyTruncated?, mimeType? }`. A request with no body to print exits 83 with the reason: not captured (skipped or evicted, see below), still loading, a WebSocket (it has messages), the response has no body (HEAD, 204, 205, 304), or none captured (redirects, failed requests). `--body --body-max N` prints the first N characters and says so on stderr (`body cut at N of M characters (--body-max 0 for all)`), so stdout stays clean for piping. These options apply to `network details` only (exit 81 for `console details`), and `--no-body` with `--body-max` exits 81.

Binary response bodies (images, fonts) are only captured in sessions started with `--capture-all`; in `--json` output they are base64 with `responseBodyBase64: true`.

A response body bdg did not capture is reported with the reason instead (`bodyNotCaptured` in `--json`, `(not captured: …)` in text, the `content.comment` in a HAR): a binary or too large body, a resource skipped by default, a body evicted at the total body budget, or one Chrome no longer had when bdg asked for it (`Chrome no longer had the body (its network buffer evicted it, or the request was cancelled)`, e.g. after several large requests in a row; another error fetching it gives `Chrome did not return the body: <error>`). Responses that have no body (HEAD, 204, 205, 304) get no reason. A request body Chrome left out of `Network.requestWillBeSent` (a multipart body with a file part: `hasPostData` is true but there is no `postData`) is reported the same way, as `requestBodyNotCaptured` and `Request Body: (not captured: …)`, so it does not read as a request without a body; bdg does not fetch it (`bdg cdp Network.getRequestPostData --params '{"requestId":"<id>"}'` does, unmasked), and the HAR export has no `postData` for it. `--body --no-body` is accepted (#567): `--no-body` wins and the metadata is printed.

**Timing (#837).** `network details` splits a completed request's time into phases and names the one that took most of it, so "why is this request slow" needs no HAR export:

```
Duration:      1316 ms
Timing:        queued 820 ms · dns 12 ms · connect 35 ms · tls 28 ms · send 1 ms · wait 380 ms · download 40 ms
               Most of the time (820 of 1316 ms) was spent in queued: the request waited for a connection or a free slot (connection limit or low priority) (HTTP/1.1: Chrome opens at most 6 connections per host)
```

| Phase | Time between |
|---|---|
| `queued` | the request being issued and its first connection or send step: connection limit, priority, cache lookup |
| `dns` | DNS lookup start and end |
| `connect` | TCP connect (TLS excluded), plus proxy resolution |
| `tls` | TLS handshake |
| `send` | sending the request |
| `wait` | end of the send and the first byte of the response (TTFB, the server's time) |
| `download` | first byte and the last byte of the body |

A phase that did not happen (`dns`, `connect`, `tls` on a reused connection) is left out, never shown as 0. The phases add up to `Duration` (within a few ms of rounding). The line below names the dominant phase for every completed request: `wait` is server time with nothing to fix in the page, `queued` a connection limit or low priority (the 6-connections-per-host explanation only when the response was `http/1.1`), `connect`/`tls` a new connection (no keep-alive or preconnect), `download` the transferred size and time, a large body or a server sending it slowly, `dns` the lookup. Behind a proxy on this machine (the `likely a local proxy` Remote Address) the verdict adds that protocol, connect and wait times are the proxy's. A request that was cancelled or failed after its response headers arrived starts the verdict with the outcome (`Cancelled after 1002 ms (net::ERR_ABORTED); up to then most of the time (587 ms) was in wait: …`), and what it says is about the part before the end. When every phase is under 1 ms the verdict is `Too fast to split (every phase under 1 ms)` and `dominant` is absent from `timingBreakdown` (`phases` and `totalMs` stay). A redirect hop (`<id>:redirect:<n>`) has its own breakdown. `--json` has it next to the item: `data.timingBreakdown = { phases: { queued, dns, connect, tls, send, wait, download }, dominant, totalMs }` in ms (absent phases are absent keys), and `data.item.protocol` (`http/1.1`, `h2`, `h3`). Without phases the text shows `Timing: none (…)` and `--json` has `data.timingBreakdown = { unavailable }` with `cache` (served from the browser cache, no network), `pending` (not finished), `failed` (blocked, or failed before the response headers arrived; a request that failed after its headers, such as an unread body aborted, keeps its phases up to the failure), `service-worker` (`response.fromServiceWorker`: a service worker answered it, so the time is the worker's, not the network's) or `no-timing` (Chrome reported none or inconsistent offsets; always for data:/blob: URLs and WebSockets, even when cached). The raw `item.timing` is unchanged.

`network details` shows the address Chrome connected to with its port (`Remote Address: 93.184.215.14:443`; `serverIPAddress` and `serverPort` in JSON). Behind a proxy that is the proxy's address. CDP has no proxy flag, so bdg guesses: a loopback address on another port than the URL's (its explicit port, else 80/443) for a host that is not this machine is labelled `127.0.0.1:9000 (loopback; likely a local proxy)`. A host mapped to loopback in `/etc/hosts` (`myapp.test`) is connected to on the URL's port and gets no label; a proxy on another machine cannot be told apart from the server. A header the server sent several times (CDP joins the values with newlines) is listed one value per line, and a value repeated verbatim once, with how often it was sent: `Strict-Transport-Security: max-age=63072000 (sent 2 times)`. `Set-Cookie` lines are all listed, repeated ones too. `--json` keeps the header as CDP reported it.

**Blocked cookies.** A `Set-Cookie` in the response headers is not proof the cookie was stored, and a missing `Cookie` header has no explanation of its own. When Chrome blocked a cookie on the request, `network details` has a `Blocked Cookies` block after the response headers, one line per cookie with what happened and Chrome's reasons: Known limit (#567): an action result (`dom click`, ...) does not mention a cookie blocked on a request it triggered; run `bdg network details <id>` for the request in `triggeredRequests`.

```text
Blocked Cookies:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  nosecure     set rejected: SameSiteNoneInsecure (SameSite=None cookie without the Secure attribute)
  wrongdomain  set rejected: InvalidDomain
  tp_lax       not sent: SchemefulSameSiteLax (SameSite=Lax cookie not sent on a cross-site request (another site, or http vs https of one host))
```

Chrome's raw reason is kept and the common ones (`SameSiteLax`, `SameSiteStrict`, `SchemefulSameSiteLax`/`Strict`, `SameSiteNoneInsecure`, `ThirdPartyPhaseout`, `DomainMismatch`, `SecureOnly`) are followed by a plain-language gloss in parentheses (human output only; `--json` `reasons` stay the raw names). `set rejected` is a `Set-Cookie` of the response that Chrome did not store (`SameSiteNoneInsecure`: `SameSite=None` without `Secure`; `InvalidDomain`: a `Domain` the response's host cannot set; `SchemefulSameSiteLax` on a cross-site response; `SyntaxError`, ...); `not sent` is a stored cookie left out of the request (`SameSiteLax`/`SchemefulSameSiteLax`, `SameSiteStrict`, `SameSiteUnspecifiedTreatedAsLax` on a cross-site request, `SecureOnly` over http, `ThirdPartyPhaseout`, ...). JSON has `blockedCookies: [{ name, kind: "set-rejected" | "not-sent", reasons }]`. Cookies that do not apply to the URL (`DomainMismatch`, `PathMismatch`, `NotOnPath`) are left out: a page has dozens of those for its other domains and paths. Only names and reasons are kept, never values (the `Set-Cookie` and `Cookie` headers above still show what the server sent). A request keeps at most 50 blocked cookies; the rest are counted (`(+3 more not kept: bdg keeps 50 per request)`, JSON `blockedCookiesOmitted`). They come from Chrome's `requestWillBeSentExtraInfo.associatedCookies` and `responseReceivedExtraInfo.blockedCookies`. Cookies `document.cookie` could not set involve no request; `bdg console` lists those as Chrome Issues.

## DOM Commands

### Pages that replace built-ins

Some pages replace JavaScript built-ins, e.g. polyfills, old frameworks (Prototype.js, MooTools), analytics wrappers or anti-bot scripts: `Element.prototype.querySelectorAll`, `JSON.stringify`, `Array.prototype.map`. bdg's own page scripts therefore run in an isolated world of their own (`bdg` in DevTools' context menu). It shares the page's DOM but keeps the browser's built-ins.
- `dom query`, `get`, `inspect`, `layout`, `audit`, `wait`, `form`, `a11y`, `screenshot` and the element lookup of actions find and describe the same elements as on any page. Same-origin iframes are searched from that world too.
- Actions (`click`, `fill`, `hover`, `press-key`, `scroll`, `submit`) still act in the page's world, so the page's event handlers see them. When the page replaced the selector search (`querySelectorAll`, `matches`, the NodeList or Array iterator, `Array.prototype.map`, …), the element is found in bdg's world and handed over. The result then warns: `the page replaced built-ins bdg's scripts use (…); bdg found the element in its own world, but the action runs in the page's and may misbehave`. The warning names four; `--json` lists all in `replacedBuiltins`.
- Action scripts avoid the built-ins pages most often replace: the disabled check reads the element's own attributes (not `matches(':disabled')`), events come from `document.createEvent` (MooTools 1.2 replaces `Event`), and option lists and the click probe use no `Array.from` or `forEach`.
- Anti-bot scripts make DOM APIs throw (`getBoundingClientRect`, `getComputedStyle`, `scrollIntoView`, `focus`, `dispatchEvent`, the `value` setter). When an action's script throws on a page that replaced built-ins it uses, the error names all of them and what was thrown, exit 90: `The page replaced built-ins bdg's click script uses (Element.prototype.getBoundingClientRect), and the script failed: Error: anti-bot: gBCR` (the same for `press-key`: `bdg's press script`). A failed fill may already have written the value without the page seeing input or change events. Other failures on such a page add the replaced built-ins to the suggestion and point to `bdg eval`. On a page that replaced nothing, an action script the page's own code made throw (an element whose `dispatchEvent` throws) exits 91, like `eval`; the message says the page's own code threw during the action, and the suggestion covers a listener or a method the page replaced on the element (`bdg dom listeners`, `bdg eval`).
- Whether a built-in was replaced comes from CDP's description of the function, so a page that also replaces `Function.prototype.toString` or `.call` cannot hide it or make every built-in look replaced. A getter or setter the page defined (`window.getComputedStyle`, `HTMLInputElement.prototype.value`) counts as replaced.
- `eval`, `dom listeners` (which reads React and jQuery handlers) and `bdg cdp` run in the page's world, as before. `eval` copies an object result with the page's built-ins (`Object.keys`, `Function.prototype.call`, …) only when the page left them alone. Otherwise the browser copies it: JSON-like values exactly, `undefined`, NaN, functions, DOM nodes, dates, maps and sets as null or `{}`, with a warning naming the replaced built-ins (stderr; JSON `warning`). A result the browser cannot copy either (a cycle, a BigInt) is shown as its preview string, with a warning.

### Selectors

DOM commands (`query`, `get`, `click`, `fill`, `hover`, `press-key`, `scroll`, `submit`, `layout`, `wait`, `listeners`, `screenshot --selector/--scroll`, `a11y describe`) take CSS selectors and search the page like a user sees it: the document, open shadow roots and same-origin iframes (nested ones included). Closed shadow roots and cross-origin iframes cannot be searched: use `bdg eval --frame <frame>` for a cross-origin iframe (see `bdg dom frames`). The elements of a closed shadow root are in the accessibility tree: find them with `bdg dom a11y query` (`role=textbox` for its fields, `'role=button name=Pay'` for a button) and pass the index to `dom fill`, `dom click` or `dom get` (`bdg dom a11y query role=textbox`, then `bdg dom fill <index> "Ada"`); `dom inspect` on the host shows no child tree, and `dom form` does not list such fields but names the host. A selector cannot cross into a shadow root (`my-modal form` matches nothing even when the form is in `my-modal`'s open shadow root), but none needs to: `form` finds it. A selector that finds nothing because of that says so (`my-modal hosts a shadow root, which a selector cannot cross into; bdg searches open shadow roots itself: use "form"`).

**Human output says what the data says** (#645, #585, #734). `dom query`, `dom get` and the `dom inspect` header write attribute values and ids on one line with `"`, `\` and control characters escaped (`say \"hi\"`, newline as `\n`) and cut in the middle at 40 characters; `--json` and `--raw` keep the values whole. Links and form targets (`href`, `action`) of the page's own origin (scheme, host and port) show as their path, query and fragment (`/register/?a=1`); every other URL shows in full with its scheme (`https://example.com/docs`), and a protocol-relative `//host/y` is shown as written. `dom query` names an icon-only button after the tag (`[2] <button class="icon"> "Open menu"`) from `aria-label`, `aria-labelledby` or an SVG `<title>` (JSON `accessibleName`, set only when there is no text `preview`). `dom get` lists `invalid` among a field's states. `dom a11y describe` prints `Name: (none)` and `Description: (none)` when missing and `A11y node ID` and, whenever the node has one, `Backend ID` (also when equal). `dom inspect --json` adds `id`, the element id as it is. Action `Element:` quotes the name with `"` and `\` escaped.

Three Playwright-style filters can be added to an element of a selector (of each selector in a list), alone or combined:

| Filter | Keeps elements whose... |
|--------|-------------------------|
| `:has-text("text")` | text (whitespace collapsed) contains `text`, case-insensitive; also matches ancestors, so give an element selector. Empty text is rejected (exit 81) |
| `:text-is("text")` | text (trimmed, whitespace collapsed) is exactly `text`, case-sensitive |
| `:visible` | is rendered, has a non-empty box and `visibility: visible` (not `display:none` or inside it, not inside a closed `<details>` or under `content-visibility: hidden`, not zero-size), or shows content through its descendants as `dom layout` decides: a `display: contents` element or slot whose content shows, an inline element around block or floated content, a `visibility: hidden` element with a `visibility: visible` descendant that paints (text, a background, border or shadow, an image; an empty box or `opacity: 0` does not count); unlike Playwright, an element that an ancestor's overflow clip cuts away entirely (a `height: 0; overflow: hidden` accordion, `dom layout`'s `clipped by …: zero height`) does not match, while one partly clipped by a container with area does; like Playwright, `opacity: 0` and a `clip-path` cutting it away still count as visible (`dom layout` and `dom inspect` call them hidden) |

The text is the rendered text (`innerText`) of a visible element and its `textContent` when it is hidden (`display: none`, `visibility: hidden`), so, like Playwright, text filters match hidden elements too: add `:visible` to leave them out. Button inputs (`input[type=submit|button|reset]`) match by their value. When a selector with `:visible` matches nothing, the error says how many elements match without it.

```bash
bdg dom click 'button:has-text("Save")'            # Button containing "Save"
bdg dom click 'nav a:text-is("Home")'              # Link whose text is exactly "Home"
bdg dom query 'li:visible'                         # Only rendered list items
bdg dom fill 'input[name="q"]:visible' "shoes"     # The visible one of several inputs
bdg dom query '.item:has-text("x"):visible, button:has-text("Load more")'
```

**Scoped to a row or label.** A filter on an earlier element of the selector scopes the rest: the part after it is matched inside each element that passes the filter. This reaches the control in the row or label that holds the text. Only a descendant (space) or child (`>`) combinator can follow a filtered element (`+`/`~` exit 81). Filters also work inside `:has()`, which tests what an element contains:

```bash
bdg dom click 'li:has-text("Write report") .toggle'           # The checkbox in the row saying "Write report"
bdg dom click 'li:has(label:text-is("Write report")) .toggle' # Same, by the exact label text
bdg dom fill 'label:has-text("Customer name") input' "Ada"    # The input inside that label
bdg dom click 'tr:text-is("Ada Lovelace") > td button'        # A button in a table row
```

A descendant step after a filter (and a `:has()` with filters) also searches the open shadow roots under the element, with the whole step inside one shadow tree (`my-card:has-text("Pro") button` finds a button in the card's shadow root); a child step (`>`) stays in the element's own tree. Matches come in document order, each once. Inside other pseudo-classes (`:not(:visible)`, `:is(a:has-text("x"))`) or after a sibling combinator inside `:has()` (`:has(+ a:visible)`) the filters are rejected with exit 81; a `:has()` with filters is already relative, so write `:has(> a:visible)`, not `:has(:scope > a:visible)`. Text may be double- or single-quoted (escape a quote inside with `\`) or unquoted (`:has-text(Save)`). Other Playwright syntax (`:text()`, `text=…`, `>>`) is not supported.

**Labels stand for their control.** `dom fill`, `dom click` (and `--double`) and `dom press-key` on a `<label>` act on its form control (`label.control`: the `for` target or the control inside it), like Playwright; the result's element type says so (`input (via label)`). A click goes to the label itself when the control is hidden or transparent (custom checkboxes), which activates the control the same way. Filling a label without a control exits 81 and suggests `bdg dom a11y query 'name=…'` or `bdg dom form`.

**Fields a user cannot change** exit 81 with the reason: `The element is disabled (disabled attribute)` (or `inside a disabled <fieldset>`, `aria-disabled="true"`), `The element is read-only (readonly attribute)` (or `contenteditable="false"`, also on the editor around the element, e.g. TinyMCE in read-only mode, and `aria-readonly="true"`), `The element is inert (inside an inert element)`; any other element says it is not an input, textarea, select or contenteditable element.

```bash
bdg dom fill 'label:has-text("Customer name")' "Ada"   # Fills the field the label names
bdg dom fill "sl-input" "Ada"                          # A web component: fills the one field in its shadow root
bdg dom click 'label:text-is("Remember me")'            # Checks the checkbox
```

### Accessibility Tree Inspection

Inspect the accessibility tree exposed by Chrome DevTools Protocol.

```bash
# View full accessibility tree
bdg dom a11y tree               # The first 50 nodes, depth-first, indented
bdg dom a11y tree --json        # The same 50 nodes as JSON, with count and omitted
bdg dom a11y tree --depth 3     # Only the top levels (0 = root only)
bdg dom a11y tree --limit 0     # Every listed node (megabytes of JSON on a long page)

# Query nodes by role, name, or description
bdg dom a11y query role=button                    # Find all buttons
bdg dom a11y query name=Submit                    # Find by accessible name (substring, case-insensitive)
bdg dom a11y query 'name=E-mail address:'         # A name with spaces or colons: quote the whole field
bdg dom a11y query 'role=textbox name=E-mail address:'  # Combine criteria (AND logic)
bdg dom a11y query 'description=Click to submit'  # Find by description
bdg dom a11y query role=button --json             # JSON output
bdg dom a11y query role=link --limit 0            # List all matches (default: the first 50; --json: 100)
bdg dom click 0                                   # Act on a match by its index

# Describe specific element by CSS selector
bdg dom a11y describe "button[type='submit']"     # Get accessibility info for element
bdg dom a11y describe "#login-form"               # Query by ID
bdg dom a11y describe ".nav-link:first-child"     # Complex selectors supported
bdg dom a11y describe --json                      # JSON output
```

**Query Pattern Syntax:**
- `role=<value>` - Filter by ARIA role (case-insensitive)
- `name=<value>` - Filter by accessible name (case-insensitive)
- `description=<value>` - Filter by accessible description (case-insensitive)
- Combine with spaces or commas for AND logic: `role=button,name=Submit`
- `key:value` works too. A role ends at the next field; a name or description runs to the next `role=`/`name=`/`description=` with a value, or to the end of the argument, so it may contain spaces and colons (`'name=E-mail address:'`). Quote the whole pattern for the shell (`name="E-mail address:"` reaches bdg without its quotes, which is fine when the name is last). A `word:` inside a name that looks like a misspelled field (`name=Save rol:button`) exits 81 with a "did you mean"; quote the name if it really contains it. Put a value in inner quotes when it contains field-like text: `'name="Choose role: admin" role=combobox'`

**Output:**
- Tree view shows role, name, description, and key properties
- Ignored nodes are automatically filtered out
- Text boxes, blank text, text repeating its parent's name and nameless layout wrappers (`generic`, `none`, `presentation`, layout tables) are left out; their children move up a level
- `a11y tree` lists the first 50 nodes depth-first, in human and JSON output (`--limit <n>`, `0` for all; `--depth <n>` lists only the top levels, `0` the root). A cut tree ends with `Showing the first 50 nodes` and `20067 more: --limit 0 lists all, --depth <n> limits the levels, or search with bdg dom a11y query "role:<role>"`. JSON has `count` (every node of the tree), `nodes` (each with its `depth`, 0 = the root, instead of `childIds`), `omitted` (nodes cut by `--limit` or `--depth`) and `skipped` (text boxes, blank or repeated text, nameless wrappers: never listed, also not with `--limit 0`), so `count` = listed + `omitted` + `skipped`. For the raw tree with every node: `bdg cdp Accessibility.getFullAXTree --json`. On Wikipedia "United States" the default JSON is 7 KB; `--limit 0` is 2.6 MB
- Secret values are masked (`value: ••••`, the text Chrome lists under a secret field left out), and so is the part of a name or description that comes from a secret field through `aria-labelledby` or `aria-describedby` (`Confirm ••••`; a description wholly), and the `alert` Chrome adds for the invalid field it focused after a blocked submit when its text is a secret field's validation message (`[Alert] "••••"`; an ordinary field with the identical message is masked too). A tree in which anything was masked ends with `Secret values shown as •••• (read them with bdg eval)` (JSON `masked: true`): see [Secret field names](#secret-field-names)
- `a11y describe` lists relations by the ids of the related elements: `labelledby: #nl-label`, `controls: #a, #b` (in JSON space-separated as in the ARIA attribute, `"labelledby": "nl-label"`; their text is in `name` and `description`). A related element without an id is left out
- `a11y query` lists each element once (an element the page and its frame's tree both report is not repeated) and the first 50 matches in human output, 100 with `--json` (`--limit <n>`, `0` for all; `... and 213 more` says how many it left out; `count` is the total and `omitted` the rest). All matches are indexed: `bdg dom click 55`, `fill`, `hover`, `press-key`, `scroll`, `submit`, `layout`, `get` and `listeners` take them, also for an element of a cross-origin iframe of the same site, such as a consent dialog served from a subdomain (its scripts then run in that iframe, mouse events land on it through the iframe's position and scale, including its border, padding, `transform: scale()` and `zoom`, and `layout` places it in the top-level page; a rotated or skewed iframe, or one that cannot be measured, exits 83 rather than clicking somewhere else)

**JSON Output (jq-friendly):**

The `--json` output returns nodes as an array for natural jq filtering. To search the whole tree, `bdg dom a11y query` is cheaper; `--limit 0` filters every node:

```bash
# Get first node
bdg dom a11y tree --json | jq '.data.nodes[0]'

# Find all checkboxes (or: bdg dom a11y query role=checkbox)
bdg dom a11y tree --json --limit 0 | jq '[.data.nodes[] | select(.role == "checkbox")]'

# Find by name pattern
bdg dom a11y tree --json --limit 0 | jq '[.data.nodes[] | select(.name | test("submit"; "i"))]'

# Outline: roles and names of the top levels
bdg dom a11y tree --json --depth 2 --limit 0 | jq '.data.nodes[] | {depth, role, name}'
```

**Shell Quote Handling:**

Attribute selectors with quotes can be tricky due to shell escaping. If you see "No nodes found matching" with an attribute selector, the shell may have stripped quotes.

Recommended pattern for attribute selectors:
```bash
# Step 1: Query first (caches results)
bdg dom query '[data-test-id="marketing-consent"]'

# Step 2: Use index to inspect (0-based)
bdg dom a11y describe 0
```

### Element Inspection

Get semantic accessibility structure or raw HTML for page elements.

```bash
# Semantic output (default) - 70%+ token reduction
bdg dom get "h1"                              # Get semantic A11y representation
bdg dom get "button"                          # [Button] "Submit" (focusable)
bdg dom get "#searchInput"                    # [Searchbox] "Search" (focusable)
bdg dom get ".nav-link"                       # First matching element
bdg dom get ".nav-link" --index 2             # Third match (0-based)
bdg dom get                                   # The body (default selector)
bdg dom get "#content"                        # [Generic] <div#content> + a Text: line (up to 500 characters; #id shown when it has one, JSON domContext.id)
bdg dom get "#content" --full                 # All of its text
bdg dom get "#tinymce"                        # [Generic] "Rich Text Area…" + Text: Your content… (name differs from the text)

# Raw HTML output
bdg dom get "h1" --raw                        # Get full HTML with attributes
bdg dom get "button" --raw --all             # Get all matching elements
bdg dom get "button" --raw --index 2         # Get 3rd matching element (0-based)
bdg dom get --node-id 123                    # Get by backend node id (backendNodeId in dom query and dom get --raw --json, backendDOMNodeId in dom a11y describe/query --json)
bdg dom get body --raw --full                # All of the HTML (default: the first 20000 characters)

# JSON output
bdg dom get "h1" --json                       # A11y node structure as JSON
bdg dom get "h1" --raw --json                # HTML as JSON
```

`--raw` prints the first 20000 characters of each element's HTML followed by `… N more chars (use --full)`; in `--json` an `outerHTML` over 20000 characters is cut with `truncatedFrom` (its original length). `--full` prints it whole.

Secret values are masked in the HTML as `dom query` masks them (same rule, see `dom query`): the `value` attribute of a sensitive input reads `value="••••"`, and so does a hidden input's (`<input type="hidden" name="csrf" value="••••">`: hidden inputs often hold CSRF or session tokens, and `dom query` leaves their values out), a sensitive textarea's text `••••`, and each option of a sensitive select `••••` (its `value`, `label` and text), for the element read and for the fields inside it (`dom get form --raw`, also in `<template>` content, judged without the CSS check), also inside an iframe's `srcdoc` (judged on the parsed text, without the CSS check; a `srcdoc` with a masked field is shown re-serialised, one without as written), with `--raw`, `--all` and `--node-id` alike. A node inside a sensitive field read by `--node-id` (a textarea's or option's text node, an option, or the user-agent shadow root Chrome keeps the field's text in) shows `••••` as its text. `--json` has the masked HTML and attributes (`attributes.value: "••••"`, a masked `attributes.srcdoc`) and `masked: true` on such a node; human output ends with `Secret values shown as •••• (read them with bdg eval)`. The page itself is not changed. There is no opt-out (`dom query` has none either): read a value with `bdg eval`. Only form-control values are masked: inline scripts are shown as written, so a token in a `<script>` literal (`const t = 'INLINE-TOKEN'`) appears in `dom get script --raw` and `dom get body --raw` as it does in the page source (as in the default HAR and `network details --body`).

**Semantic vs Raw HTML:**

| Feature | Semantic (Default) | Raw HTML (`--raw`) |
|---------|-------------------|-------------------|
| **Token Efficiency** | 70-99% reduction | Full HTML |
| **Use Case** | AI agents, automation | Debugging, inspection |
| **Format** | `[Role] "Name" (properties)` | Complete HTML with attributes |
| **Filtering** | First match, or `--index` | `--all`, `--index`, `--node-id` |

**Semantic Output Examples:**
```text
[Heading L1] "Welcome"
[Button] "Submit Form" (focusable)
[Link] "Learn more" (focusable)
[Searchbox] "Search" (focusable, required)
[Navigation] "Main menu"
[Paragraph]
[Generic] <div#content>
Text: Welcome to the docs. This guide covers ... (cut at 500 characters; --full shows all of it)
```

An element whose text is longer than the one-line preview gets a `Text:` line with up to 500 characters of it (whitespace collapsed); `--json` has it as `domContext.text`. An element without text or name says what it holds instead: `No text; holds 1 element: iframe (see its HTML with --raw)` (`domContext.children`, `childCount`), e.g. a body that only holds an error page's iframe. A web component says what its shadow root holds, with aria-labels: `No text; its shadow root holds 1 element: button.icon-button "Close" (see it with bdg dom inspect)` (`domContext.shadowChildren: true`, `domContext.shadowRootMode: "open"`). A closed shadow root is named so and points to the accessibility tree instead, since selectors and `dom inspect` cannot reach it: `No text; its closed shadow root holds 1 element: form (selectors and dom inspect cannot reach it; bdg dom a11y query, e.g. role=textbox, lists its elements by index for dom fill, dom click and dom get)` (`domContext.shadowRootMode: "closed"`). Scripts, styles and templates are not listed.

`--json` has every class of the element in `domContext.classes` (`dom a11y describe` too; `--raw`: `nodes[].classes`), `[]` when it has none.

**When to use `--raw`:**
- Need exact HTML structure with classes and attributes
- Multiple elements required (`--all`)
- Specific element selection by node id (`--node-id`)
- CSS/HTML debugging

**Token Efficiency:**
- Simple elements: 45-75% reduction
- Complex elements: 82-99% reduction

### Element Query

Find elements by CSS selector (returns compact summary).

```bash
bdg dom query "button"                        # Find all buttons
bdg dom query ".error-message"                # Find by class
bdg dom query "#login-form input"             # Complex selectors
bdg dom query "button" --json                 # JSON output
bdg dom query "div" --limit 0                 # Every match (slower on a large page)
```

**Output:**
- Each match shows its `type` only when the page sets the attribute, as written (`<input type="EMAIL">`). An implicit type (a field without `type` is text, a `<button>` in a form submits) is not shown, because no selector `[type=…]` matches it; `--json` `attributes.type` is the live type (`text`, `submit`) and `dom get --json` has the written one as `typeAttribute`
- Shows the count of all matches and a preview of the first 50 (`--json`: 100), with `... and 49953 more (--limit 0 lists all; indices 0-999 work with other commands)`; `--limit <n>` lists the first N (0 = all). JSON has `count` (all matches), `nodes` (the listed ones), `omitted` and, when not every match can be used by index, `indexed`
- The first 1000 matches (or `--limit` of them, if more) are described and cached, so indices past the listed ones work with other commands; an index past them says so and how to index more. A page with 50000 matches answers in about half a second instead of 20 s
- `backendNodeId` (in `--json`, and as the number shown by `dom get --node-id`) is the **backend node id** (the `nodeId` field with the same value was removed in 1.0). Use it with CDP (`bdg cdp DOM.resolveNode --params '{"backendNodeId":N}'`; `DOM.describeNode` and `DOM.getBoxModel` take `backendNodeId` directly; `DOM.getAttributes` and the other methods that take a `nodeId` do not accept it). `dom get --raw --json` has it too. In the default `dom get --json` view `node.nodeId` is the accessibility id and `node.backendDOMNodeId` the backend one; the same holds in `dom a11y` output (`describe`, `query`), where `nodeId` is the accessibility node id (a string) and `backendDOMNodeId` is the DOM one.
- Lists the index, tag, the first class and how many more there are (`class="px-2 +4"`, the count `dom inspect` shows as `(+4)`; on utility-CSS pages the full list was most of a row), and text preview (the text as rendered: hidden parts left out). Declaration-like tokens (ending in `:`, `;` or `,`, as in `class="brush: js;"`) are left out of the row and of the count, as in `dom inspect`. `--json` has every class in `classes` (`[]` when it has none), as do `dom get <index> --json` (`domContext.classes`) and `dom get <index> --raw`; human `dom get` output names classes only for an element without an accessible name
- Each match shows the attributes that identify it by its type, in its tag: id, name and type, then for `img` the file name of `src` and `alt`, for `a` its `href`, for `input` its placeholder and current value (checkboxes and radios their `value` attribute and `checked`), for `textarea` its name, placeholder and value, for `button` its type (in a form also without a type attribute: `submit`), for `select` its name and the selected option (`selected="Price (low to high)"`), for `iframe` the host of `src`, and for `form` its `action` and `method`, e.g. `[0] <img src="…/sl-404-Cq1a9k9X.jpg" alt="Sauce Labs Backpack" class="inventory_item_img">`. Absolute URLs keep `//` before the host (`href="//saucelabs.com"`) so they do not read as relative paths; values over 40 characters are cut in the middle. `--json` has the full values in `attributes` on each node (an object; keys by element type as above, all strings except `checked`, a boolean; absent for other elements), e.g. `{ "src": "/assets/sl-404-Cq1a9k9X.jpg", "alt": "…" }`; `dom get` shows the same attributes after the role (`[Image] "Sauce Labs Backpack" src="…/sl-404-Cq1a9k9X.jpg"`, `domContext.attributes` in JSON, also in `dom a11y describe`), leaving out values equal to the accessible name
- Secret values never leave the page, in human output or JSON: a hidden input's value is not read, and the value (or a select's selected option) of a sensitive field is replaced by `••••` whatever its length. Sensitive means a password field (live type or type attribute), a field masked by CSS (`-webkit-text-security`), `autocomplete` `cc-*`, `one-time-code`, `current-password` or `new-password`, or a field whose name, id or autocomplete is a secret field name (one list for DOM masking and HAR export, see [Secret field names](#secret-field-names): passwords incl. `pass` and `pw`, one-time codes, PINs, card data, API keys, tokens, secrets, sessions, CSRF fields; this covers a password field switched to text by a "show password" button), or a text-like control (a text, search, tel, email, url, number or password input, a textarea, a select; not a contenteditable element, whose text is not masked) whose label text is a secret field name: its `aria-label`, the text of its `aria-labelledby` targets, its `<label for>` or wrapping label, its placeholder or title (`<input aria-label="Password">`, `<label>Token <input></label>`, a placeholder `API key`, a label `Security code`). A "Show password" checkbox or a button is never masked by its label. The trade-off is over-masking: a field whose label text merely mentions a secret term is masked too (`Session name`, a search box with the placeholder `Search tokens`, and the first field of `<label>Username <input> Password <input></label>`, which Chrome gives the whole label text); `bdg eval` reads such a value. A secret select shows no option text (no text preview; `dom form --json` lists its options as `••••`). `dom get` and `a11y describe` mask the accessibility value of such a field too (`domContext.sensitive: true`), and the part of an accessible name or description that comes from a secret field through `aria-labelledby` or `aria-describedby` (`Confirm ••••` for a field labelled by a card number field; a description wholly). `dom get --raw` and `dom get --node-id` mask the same fields in the HTML (see Raw HTML output). There is no opt-out: `bdg eval` reads a value as it is (`bdg eval 'document.querySelector("#pw").value'`)
- Selectors search open shadow roots and same-origin iframes, not closed shadow roots or cross-origin iframes (see [Selectors](#selectors))
- No match exits 83, like `dom get` and `dom a11y`, and leaves an empty list, so an index used next says that this query matched nothing (see [Cached indices](#cached-indices))
- Matches outside the viewport or hidden get a hint: `(below fold)`, `(above viewport)`, `(left of viewport)`, `(right of viewport)`, `(hidden)`, or `(out of view in ul#list)` for one scrolled out of a container; `--json` has `inViewport` (and `clippedBy`) for the first 100 matches (see `dom layout`). When more are listed, a note says so (`Visibility is checked for the first 100 matches only`, JSON `viewportChecked: 100`)
- `<option>` elements show their `value` attribute and label: `[2] <option value="ca"> Canada (hidden)`
- Text previews (here, in `dom get`, `dom layout` and action output) leave out close buttons (`.close`, `aria-label="Close"`/`"Dismiss"`, a button or link showing just `×`) and `aria-hidden` icons, so a flash message does not end in `×`
- Text previews (here, in `dom get`, `dom layout`, `dom inspect` and action output) read web components as they render: the text a component draws from its shadow root (its labels, a dialog title, fallback content of an empty slot), the light-DOM content it shows through a `<slot>` in place of that slot (`<p><slot></slot></p>` reads as the slotted text, not empty), and nothing of light-DOM content no slot shows. Blocks are set apart, so a card reads `Blue Widget $19.99`, not `Blue Widget$19.99`
- A match in a shadow root names its host by the host's visible text, cut at 30 characters with `…`: `(in shadow root of <x-card#c3 "Visible Title Three Body three…">)`
- No match exits 83 with one message on every command that takes a selector (`No nodes found matching "#nothing"`, in `--json` too). For a selector that is a single id or class, the error suggests up to 3 similar ones on the page (`Did you mean #remove-sauce-labs-backpack? (similar id on the page)`; near-typos first, then names sharing their end, then their start); it names closed shadow roots by their host (`The page has closed shadow roots (in <x-vault>), which are not searched.`, with the way in: `bdg dom a11y query role=textbox`, then the index with `dom fill`, `dom click` or `dom get`; the first 20 defined custom elements without an open shadow root in the top document are checked, and the note says so when the page has more and none of those hosts one; closed roots on plain elements such as `div` and inside iframes are not named), cross-origin iframes and `<object>`/`<embed>` documents only when the page has them (selectors do not search them). The message and these hints are the same for `dom click`, `hover`, `fill`, `submit`, `press-key`, `scroll`, `get`, `inspect`, `layout`, `listeners`, `screenshot` and `a11y describe`
- One `Next:` line follows (hidden with `-q`): `bdg dom get 0` (text), `bdg dom get 0 --raw` (HTML), `bdg dom layout 0` (position). They take the index, so they work for matches in shadow roots and iframes too

#### Cached indices

A numeric argument (`bdg dom get 0`, `bdg dom click 3`, `bdg dom screenshot out.png 0`) is an index into the last list of `dom query`, `dom form` or `dom a11y query` in this session. One cache holds the last of them: each of these commands replaces it.

- Every index-based success names the list it resolved against: `From index 3 of the last dom a11y query "role=button"` above the output of `dom get` (also `--raw`), `dom a11y describe`, `dom inspect`, `dom listeners` and `dom screenshot`, the headline of `dom layout`, and the `Element` row of actions (`click`, `fill`, `hover`, `press-key`, `submit`, `scroll`). JSON has `data.indexSource: { index, command, query? }` (`command` is `dom query`, `dom form` or `dom a11y query`; `query` is the selector or a11y pattern)
- Run a list command and the index commands that use it one after another. An index command running in parallel with `dom query`, `dom form` or `dom a11y query` may resolve against the new list; its output then names that list, so check `From`/`indexSource` when commands overlap
- The cache file is replaced in one step, so a command reading it while another one writes it sees the old list or the new one, never a partial file
- An index past the list: `Index 24 is out of range for the last dom query "#legacy-pass" (1 result)` (87), also after a navigation
- An element that is gone (removed, or the page navigated): `The element at index 0 of the last dom query "h3" is no longer in the page` (87); re-run the query
- A query that matched nothing: `The last dom query "#nothing-here" matched nothing, so it has no index 0` (81)
- No query in this session yet (each session starts without a list): `No query in this session yet` (81); no session at all exits 83

### Secret field names

One list decides which field names hold secrets, for DOM masking (`dom query`, `dom get` incl. `--raw` and `--node-id`, `dom form`, `dom a11y`, `dom inspect`, the `dom fill` echo; applied to a field's name, id and autocomplete, and for a text-like control to its label text), for the HAR export's body, form and URL parameter redaction, and for the network output masking of `network details` and `network headers`. A name counts when, case-insensitively and with camelCase split into words (`apiKey` is `api_Key`), it contains:

- anywhere in the name: `passw`, `pwd`, `passcode`, `passphrase`, `cvv`, `cvc`, `security_code`, `card_verification`, `token`, `secret` (not `secretary`), `credential`, `jwt`, `bearer`, `oauth`, `api_key`/`apikey`/`api-key`, `private_key`, `access_key`, `authoriz`, `auth_code`, `code_verifier`, `session`, `cookie`, `csrf`, `xsrf`, `refresh`, `signature`
- as a whole word (between non-letters or at an end): `pass`, `pw`, `otp`, `totp`, `pin`, `ssn`, `auth`, `sid`, `csc`, `card_number`/`cardNo` and `cc_number`/`cc-num`/`ccNo`; plus `creditcard`/`credit_card` anywhere
- two-word terms take `-`, `_` or a space between the words, as label text has spaces: `Card number`, `API key`, `Security code`, `Show password` (a checkbox is never masked by its label)

| Masked | Shown |
|---|---|
| `pass`, `user_pass`, `userPass`, `pass1`, `pw`, `userPW`, `passcode`, `api_key`, `apiKey`, `x_api_key`, `client_secret`, `csrf_token`, `authenticity_token`, `_token`, `otp`, `otpCode`, `pin`, `userPin`, `cc-number`, `ccnum`, `credit_card_number` | `passport`, `compass`, `bypass`, `passenger`, `keyword`, `monkey`, `key`, `code`, `zipcode`, `pincode`, `spinner`, `opinion`, `author`, `sidebar`, `cardholder`, `secretary`, `cc`, `accent`, `success`, `credit_limit` |
| over-masked (ordinary names with a credential word): `tokenizer`, `tokenCount`, `sessionLength`, `refreshInterval`, `cookie_consent`, `csrfEnabled`, `signature` (a forum signature too), `boarding_pass` | a secret under another name (`hash`, `license_key`, `mot_de_passe`) |

Masking hides only what bdg prints: read a masked field with `bdg eval` (`bdg eval 'document.querySelector("#api-key").value'`), keep everything in a HAR, or show it in `network details` and `network headers`, with `--include-sensitive`. The list is `SENSITIVE_NAME_TERMS` in `src/utils/sensitiveNames.ts`.

### Event Listeners

List the event listeners that run for an element: on the element itself, its ancestors (through open shadow roots), its document and its window. Frameworks attach most handlers by delegation (React on its root container, jQuery on `document`), so ancestors matter.

```bash
bdg dom listeners "#save"                     # All listeners, grouped by event type
bdg dom listeners "button" --index 2          # Third match (0-based)
bdg dom listeners 0                           # Cached query index (stale index exits 87)
bdg dom listeners "#save" --type click,keydown  # Only these event types (--type is repeatable)
bdg dom listeners "#save" --all               # Every listener of framework roots (React) too
bdg dom listeners "#save" --json
```

**Output:**
```text
Event listeners for button#save (93: 3 on the element, 74 on ancestors, 16 on document and window)

click
  target    button#save  handleSave  script 12:1:2345  [React onClick] ()=>f(e)
  document  document     rowClicked  script 5:3:12     [jQuery, delegate .row] function rowClicked() { … }
  target    button#save  u0          script 9:1:3812   [no-op] function u0(){}

Framework roots (one line per node; --all lists each listener):
  ancestor  div#__next  React root: 45 event types, capture and bubble (dispatchDiscreteEvent, dispatchContinuousEvent, dispatchEvent)
```

- The handlers that run for the element come first: event types whose nearest handler is on the element come before those handled only by ancestors, document or window (alphabetically on ties). Within a type, nearest first (`target`, `ancestor`s outward, `document`, `window`), framework handlers before plain listeners on the same node, `[no-op]` handlers last
- Handler: name, a one-line source preview (80 characters) and its location (`script <id>:<line>:<column>`, 1-based like DevTools; JSON `lineNumber`/`columnNumber` are 0-based as in CDP)
- Inline `on…` attributes and `on…` properties are included; empty handlers (React puts `onclick = function noop(){}` on clickable elements) are marked `[no-op]` and do not count as the element's own handler
- React roots are collapsed: on an ancestor recognised as a React root container (React's `__reactContainer$…`/`_reactRootContainer` keys, or dispatchers named `dispatchDiscreteEvent`/`dispatchContinuousEvent`/`dispatchEvent`), the function objects that each listen for several event types and together for many (bound functions count as the function they call) become one line under `Framework roots`; `--all` lists them one by one. Other handlers that listen for many types (an analytics listener on `document`) are never collapsed. With `--type`, only the requested types count, so `--type click` shows React's click dispatchers individually
- React: the `on…` handler props React runs for the element's events are listed with their name, source and location, marked `[React onClick]` (`framework: "React"`, `reactProp` in JSON): the element's own, and those of its React parents, found by walking React's fiber tree (so a portal's React parents count, shown by their description, and DOM parents outside the React tree don't; without a fiber, the DOM ancestors). Props are read from `__reactProps$…` (React 17-19), `__reactEventHandlers$…` (React 16) or the fiber's `memoizedProps`, without running getters. The event type comes from the prop (`onClick` → `click`, `onClickCapture` → `click` with `useCapture`, `onDoubleClick` → `dblclick`, `onFocus`/`onBlur` → `focusin`/`focusout` as React listens for them, `onGotPointerCapture` → `gotpointercapture`). Parents' bubble-phase props for events React does not bubble (`onMouseEnter`/`Leave`, `onPointerEnter`/`Leave`, `onScroll`, `onLoad`, `onError`, media events, …) are left out. At most 50 props are listed per call, after `--type` filtering (`reactHandlersSkipped` counts the rest). Nested React roots (a root mounted inside an element of another root) are followed into the outer root from the inner root's container, as React dispatches them, so the outer root's props are listed too
- Preact: Preact runs its handlers from a proxy listener on the element itself; the proxy is replaced by the handler Preact runs, with its name, source and location, marked `[Preact]` (`framework: "Preact"`). The handler is read from the object Preact keeps on the element (`l` in Preact 10, `__e` in 11, `_listeners` unmangled, keyed by event type and capture flag), the key taken from the proxy's own source, without running getters. A listener counts as Preact's proxy when it is named `eventProxy`/`eventProxyCapture` (unminified builds; Preact 8 keys by type alone), or when it is a short function that reads exactly the type plus its capture flag and calls that handler with the event; other dispatchers (`this.handlers[e.type](e)`) are listed as they are
- jQuery: when the page has jQuery (`jQuery._data`), its dispatcher is replaced by the jQuery handlers it runs for the element, with their real name, source and location, marked `[jQuery]`; delegated ones (`$(document).on('click', '.row', fn)`) show `delegate .row` and only when the element matches the selector. A jQuery dispatcher none of whose handlers run for the element (its delegates match other elements) is left out. At most 50 jQuery handlers are resolved per call; beyond that the dispatcher is listed as is and a note (`jqueryHandlersSkipped` in JSON) says how many were not resolved. A page whose `jQuery`/`$` globals throw only loses the jQuery details
- When an interaction event (click, input, keydown, …) has no listener of its own on the element (`[no-op]` aside), a note says how it reaches its handlers: React's `[no-op]` placeholder next to resolved React handlers, a React root container without an `on…` prop for it, jQuery delegation, or plain listeners on ancestors, document or window
- The heading names the cached index and the iframe holding the element and says where the counted listeners are (`Event listeners for p [2] in iframe#sd (3: 1 on the element, 2 on ancestors)`; framework roots count all their listeners)
- No listeners at all is not an error (exit 0); a selector without match exits 83, an `--index` out of range 81. A `--type` that matches nothing but is close to a listened type (`Click`, `onclick`) suggests it (`typeSuggestions` in JSON)
- Elements in open shadow roots and same-origin iframes are found like with the other DOM commands
- Uses `DOMDebugger.getEventListeners`; the Debugger domain is not enabled, so `debugger;` statements do not pause the page

**JSON (`data`):** `{ selector, index?, element, frame?, matchCount?, warning?, typeSuggestions?, jqueryHandlersSkipped?, reactHandlersSkipped?, listeners: [{ type, on: "target"|"ancestor"|"document"|"window", node, useCapture, passive, once, noop?, framework?: "jQuery"|"Preact"|"React", reactProp?, delegateSelector?, handler: { name, preview, scriptId, lineNumber, columnNumber } }], collapsed?: [{ on, node, framework?, types, count, capture, bubble, handlers: [{ name, preview, scriptId, lineNumber, columnNumber }] }] }`

### Element Layout

Where elements are and whether a user can see them, without a screenshot: position and size, viewport position, what covers them, and the styles that decide how they show. Takes a selector (every match, or one with `--index`) or a cached query index.

```bash
bdg dom layout "button"                       # Every match (first 20 listed; --json up to 100, the rest counted in omitted)
bdg dom layout "button" --index 2             # Third match only (0-based; out of range exits 81)
bdg dom layout 0                              # Cached query index (stale index exits 87)
bdg dom layout "#save" --json
```

**Output:**
```text
Page: viewport 1280×720, scrolled to 0,0, document 1280×2500
3 elements match "button" (page x,y and size in CSS px):
  [0] button#menu.icon "Menu"  10,10 40×40  visible
  [1] button#accept "Accept"  300,60 100×30  visible  covered by div#cookie-banner.modal
  [2] button#save "Save"  420,1180 120×40  below fold (scroll down 500px to centre it)
```

- Coordinates are CSS pixels; `bounds` is relative to the top-level page (iframe offsets and page scroll included), `viewport` to the visible area
- `inViewport`: `visible`, `partly` (with `percentVisible`), `above`, `below`, `left`, `right` or `hidden` (with `hiddenReason`: `display: none`, `visibility: hidden`, zero size, `display: contents (no box of its own)` for one with no content, `content not shown: inside a closed <details>` (why the first content of a `display: contents` element or slot does not show), `empty slot (nothing assigned, no fallback content)`; a `display: contents` element, such as a `<slot>`, is placed by the box around the content it shows, elements and text: a slot's assigned nodes, else its fallback content, and an open `display: contents` dialog component's shadow root; `bounds` is that box, `inside a closed <details>`, `content-visibility: hidden on div#…`, `clipped by div#acc: zero height` for content of a collapsed `height: 0; overflow: hidden` accordion, inside a hidden iframe, `content not shown: clipped by div: zero height` for an inline host whose content sits in a collapsed container, `opacity: 0` / `clip-path: inset(100%)` (see `invisible`)). A `visibility: hidden` element is not hidden when a descendant sets `visibility: visible` and paints (text with a visible color or a `text-shadow`, a background, border, outline or shadow with a visible color, `::before`/`::after` content, a list marker, an image; not an empty box or a transparent or cut away one; known limits: text moved out of view by `text-indent` or pushed out of a sized `overflow: hidden` box, and `filter: opacity(0)`, count as painting, and an absolutely positioned child escaping a zero-height `overflow: hidden` parent does not) (`shownBy`: that descendant, human output `shown by span#label (visibility: visible)`). An element whose own box has no area but whose content shows (an inline element around block or floated content) gets `content`: the box around what it paints (page coordinates, with its `viewport` position; `bounds` and `viewport` stay the own box), which `dom inspect` and the human `dom layout` line print as its size (`44x19 (content) @8,24`, `8,24 44×19 (content)`). Human output shows no coordinates for hidden elements
- Same-origin iframes and overflow containers (scroll lists, `overflow: hidden`) clip what counts as visible, following containing blocks (an absolutely positioned dropdown escapes a static `overflow: hidden` parent; fixed elements are not clipped). CSS `zoom` and `transform: scale()` on or around a container are taken into account. A `<body>` that scrolls on its own (the root element has `overflow` other than `visible`) clips like any container. When one cuts the element off, `clippedBy` names it (`out of view in ul#list (below)`, `out of view in body (below)`) and there is no `scrollBy`
- `scrollBy`: the page scroll (`bdg dom scroll --down/--up/--right/--left`) that brings an element fully into view; limited to how far the page can actually scroll. An element out of view is centred (the top of one taller than the viewport is aligned), like `bdg dom scroll <selector>`, so sticky headers and fixed footers at the edges do not cover it: `(scroll down 500px to centre it)`, or `to bring it into view` for an element larger than the viewport. For a partly visible element it is the smallest scroll that shows all of it, the part cut off at the top or bottom: `partly visible (87%); scroll up 5px to see all of it` (`to show it from its start`, aligning its top, when it is larger than the viewport). An element a page script moves when the page scrolls (a floating menu) may move again after that scroll
- `offScreenReason` replaces `scrollBy` when no page scroll can bring the element fully into view: `fixed position, page scroll does not move it` (the element or a container is `position: fixed` relative to the viewport, e.g. an off-canvas menu; a fixed element inside a transformed container scrolls with the page and gets `scrollBy`), `sticky position, page scroll moves it only until it sticks` (it or an ancestor is `position: sticky`, so the scroll needed cannot be told) or `beyond the page's scroll range` (e.g. a `left: -9999px` skip link). The position (`left`, `above`, `partly`, …) is kept; human output shows `left of viewport (off-screen: …)`, or `partly visible (40%); fixed position, …`
- Scroll-locked pages: when the page cannot scroll (the document is no taller than the viewport) because `body` or `html` is `position: fixed` or `overflow: hidden`, as a consent or modal dialog does, content below the fold gets `page scrolling is locked (position: fixed, overflow: hidden on body)` instead (in-flow content of a fixed `body` is not called fixed). When a visible dialog is on the page (`dialog[open]`, `[aria-modal=true]`, `[role=dialog]`, `[role=alertdialog]`), it is named as the likely cause: `…, likely by dialog div#sp_message_container_1482251`. Human output: `below fold; page scrolling is locked (…)`. Close the dialog first
- The page line names the `prefers-color-scheme` the page sees (`…, prefers-color-scheme: dark`; `page.colorScheme` in JSON), the media preference, not the theme the page renders. `page.viewport` is the layout viewport without scrollbars, the same size `dom scroll` reports
- `coveredBy`: the topmost element at the center of the largest visible box (a wrapped link has one per line), when it is another element (not one inside it), e.g. a modal backdrop or sticky header; overlays over an iframe count too. Elements of the same click target do not count, since a click there does the same: an overlay inside the link, button or label the element is in, a link to the same URL, or the overlay link of a news card over its plain headline (a "faux block link": an absolutely positioned link without text of its own spanning the card). Links with text, `[role=button]` overlays and dismiss buttons still count as covers. An ancestor counts only when it is painted above the element, e.g. a card's `::after` overlay (`dom click` reports the same element). Where the viewport or a scroll container has overlay scrollbars (macOS, mobile; they take no space), the 16 px strip along its right and bottom edges is avoided when the element shows outside it, because those scrollbars catch hit tests for about a second after a scroll. Not reported for elements hit-testing skips (`pointer-events: none`)
- `inert: true` for elements inside an `inert` element (through shadow roots): shown, but not interactive; human output adds `inert`
- `masked`: a `mask-image` on the element or an ancestor (`mask-image on div.hero`; human output `masked by …`, `dom inspect` `[masked by …]`). How much the mask hides is not evaluated, so part or all of the element may not show
- `invisible`: why an element that is rendered still cannot be seen: `opacity: 0` on it or an ancestor, including a slot or shadow wrapper around slotted content (`opacity: 0 on div#menu`), or a `clip-path: inset()` / `clip: rect()` that cuts it away entirely (the "visually hidden" pattern). These elements are `inViewport: hidden` with it as `hiddenReason` (as `dom inspect` says), but still count as visible for `:visible` (like Playwright); human output `hidden (opacity: 0)`
- Elements in open shadow roots and same-origin iframes are found like with the other DOM commands; one page-side pass measures them all
- Known limit: CSS transforms on iframes (and zoom) are not applied to the offsets of elements inside them; a rotated or skewed container (or one inside a rotated or skewed ancestor) clips at its unscaled size from its bounding box's corner

**JSON (`data`):** `{ selector, count, omitted?, page: { viewport: { width, height }, scroll: { x, y }, document: { width, height }, colorScheme? }, elements: [{ index, tag, element, text?, context?, bounds: { x, y, width, height }, viewport: { x, y }, inViewport, percentVisible?, hiddenReason?, scrollBy?: { x, y }, clippedBy?, offScreenReason?, coveredBy?, invisible?, shownBy?, content?: { x, y, width, height, viewport: { x, y } }, inert?, computed: { display, visibility, position, opacity, zIndex } }] }`

### Element Styles

What one element looks like, without a screenshot: the facts Figma's Dev Mode or the DevTools Computed pane show, grouped and with values that change nothing left out. Takes a selector (the first rendered match, or one with `--index`) or a cached index (`dom query`, `dom form`, `dom a11y query`).

```bash
bdg dom inspect "#login-button"              # Styles and child tree
bdg dom inspect ".card" --tree 3             # Deeper child tree (--tree 0 for none, --tree-limit n rows)
bdg dom inspect 0                            # Cached index
bdg dom inspect "h1" --props font-size,color,--brand   # Only these properties
bdg dom inspect "h1" --all                   # Every property that differs from the element's default
bdg dom inspect "#save" --json               # Figma-aligned JSON
bdg dom inspect ".btn-primary" --rules       # Which CSS rule sets each shown property
bdg dom inspect "h1" --why font-size         # Every declaration of one property, the winner first
bdg dom inspect ".btn" --props color --rules # Only these properties, with the rules that set them
bdg dom inspect "#hero" --no-hints           # Skip the "has no effect" hints
```

**Output** (saucedemo's username field and Bootstrap's card example):
```text
input#user-name.input_error.form_input placeholder "Username" 292x39 @814,154
box    p 10 0 · b 0 0 1 · sizing content-box · overflow clip
layout inline-block
parent div.form_group block · in-parent l0 t0 r0 b0
text   DM Sans (webfont loaded) 400 14/normal · color #484c55 · contrast 8.6 AAA · align start
fill   bg #fff
border bottom 1 solid #ededed
state  cursor text · appearance none
pseudo ::placeholder color #6d7584 · contrast 4.63 AA

div.card 288x372 @582,679 [flex] [dark theme from system; --color-scheme light for light]
box    b 1
layout flex column · position relative
parent div.bd-example.m-0 block · in-parent l0 t0 r466.8 b0
fill   bg #212529
border 1 solid #ffffff26 · radius 6
tree
  svg.bd-placeholder-img 286x180
    rect 286x180
    text 83x21 "Image cap"
  div.card-body 286x190
    h5.card-title 254x24 "Card title"
    p.card-text 254x72 "Some quick example text to bui…"
    a.btn 135x38 "Go somewhere"
```

- **Header**: element (`tag#id.c1.c2(+N)`), its text or placeholder, size and page position (`WxH @x,y`), `[flex]`/`[grid]`, then why a user might not see it (`[not rendered: display: none]`, `[hidden: …]`, `[offscreen: below]`, `[covered by div#modal]`, as `dom layout` decides; `[under transparent ul.filters (clicks land on it)]` when nothing on top paints there, so the element still shows but a click hits the other one; the cover named is the first element above that paints — a sticky header's background, not the transparent logo on it — and inside a shadow host what its shadow root paints, while an element's own shadow host never covers it). The position is the page position, or for a `position: fixed` element its viewport position (`@0,70 (fixed: viewport position)`), which scrolling does not change. An inline element with zero size around visible floated or block children is not reported hidden, and its size and position are those of the box around its content (`44x19 (content) @8,24`, JSON `rect.content: true`), what a click or a read reaches. A `visibility: hidden` element whose descendant sets `visibility: visible` and shows is not hidden either: `[shown by span#label (visibility: visible)]` (JSON `visibility.shownBy`). `[animating: background-color; values are mid-way, inspect again]` marks running CSS transitions and time-based animations (not scroll-driven ones, which do not change on their own) (JSON `animating`), whose values are read mid-way (`--why` adds `(mid-transition: …)` to such a value). `[dark theme from system; --color-scheme light for light]` marks a page rendered in its dark theme because the session follows the system's dark preference: its colors are not what a light-mode visitor sees (start the session with `--color-scheme light` to inspect the light theme). When several elements match and no `--index` is given, the first visible one (not `visibility: hidden` or `opacity: 0`; else the first rendered one) is inspected and a note says so
- **box**: margin `m`, padding `p`, border widths `b` (1–4 values like CSS shorthands), `sizing` when not the default, min/max sizes, `overflow`, and `scroll WxH` when the content is larger than the box
- **layout**: `display` (always), `position` and insets, `z`; flex/grid container settings (direction, wrap, columns/rows, justify, align, gap) and item settings when the parent is flex or grid (flex, self, order, area)
- **parent**: the element that lays it out, its display and layout, `in-parent` distances to its content edges (left, top, right, bottom) and `sib` gaps to the neighbouring siblings: answers "why isn't it centered?" and "what's the spacing?"
- **text** (elements with text, text fields and selects; none for an element without text such as an icon button or a checkbox): `in abbr` first when a descendant draws most of the visible text (text inside an `opacity: 0` descendant, such as a measuring copy, does not count) (`<a><abbr>t</abbr></a>`, text slotted into a shadow root: `in slot.label`) — the line then describes that descendant's text (`holder` in JSON); then the first font family, then in parentheses the font Chrome actually rendered when it is a fallback (`Arial (rendered "Liberation Sans")`, which catches a font that failed to load; faces of the declared family such as `DM Sans 9pt`, unreadable internal names, and any name of a web font the page loaded for that family — font files name themselves `Copyright Klim Type Foundry` or point at a local font — are not shown), or the font a generic family became (`sans-serif (resolves to "Helvetica")`, JSON `resolved`) and `webfont loaded` when the text was drawn with a downloaded font; weight and size/line-height (`400 14/20`), color, the WCAG contrast ratio against the background behind the text (ancestors composited, rounded down, so 4.49 never shows as 4.5) with `AAA`/`AA`/`AA large`/`fail`, `on #fff` when that background comes from an ancestor (`inherited` in JSON), `(faded: opacity 0.4)` when it or an ancestor is translucent (each translucent element fades its own background along with the text, as the browser composites them: white text in an `opacity: .5` black box reads `on #808080`); `≈` and `(approximate: …)` without a pass/fail level (JSON `approximate`; `level` is still the estimate's) when the number cannot be exact: a background image or gradient behind the text, a `mix-blend-mode` or `filter` on the text or an ancestor, content painted behind the text that is not its ancestor (`img behind`, `canvas behind`, a positioned layer, unless one of the text's own opaque backgrounds hides it) or on top of it (`div.overlay on top`) — these two are found by hit-testing (also layers with `pointer-events: none`), so only for text in the viewport; alignment (always, `start` included), transform, letter spacing, decoration, white-space, text-overflow and line clamp, font features. No contrast for text no one can see (not rendered, `opacity: 0`, `visibility: hidden`). A container shows only what it sets differently from its parent, with the font its text was rendered in
- **fill**: background color, each image or gradient layer (file name) with its own size and position (`size 16 12 at calc(100% - 12px) 50%`), `clipped to the text` for gradient text (`background-clip: text`), opacity, blend mode; for an SVG element its `fill` and `stroke` (with width). **border**: one line when all sides match, else per side; radius; outline. **fx**: shadows (transparent layers dropped), transform, filter, backdrop, clip-path, mask, animation. **state**: cursor, `pointer-events: none`, visibility, `user-select: none`, `appearance: none`
- **pseudo**: `::before`/`::after` with content (position and `inset` offsets, size, background, shadow, transform); `bdg dom inspect "a::after"` inspects the link and says its pseudo-element is on this line and a field's `::placeholder` color, its style and weight when not the field's, and its own contrast (`::placeholder color #e6e6e6 italic · contrast 1.23 fail on #fefefe`); the text line's contrast is the typed text's
- **tree**: children to depth 2 (`--tree`), one line each with size, `[flex]`/`[grid]` and text; `(shadow root)` for rows in a shadow root, `via slot.label` / `via div.row (contents)` for rows reached through a slot or a `display: contents` wrapper, and a text-only slot as `slot.label (contents) "Text"`; identical siblings grouped (`li.item ×33 266x107`), children that are not rendered counted (`(+N not rendered)`), at most 20 rows (`--tree-limit`); an element hosting a closed shadow root, whose children no page script can see, gets `shadow closed root, not shown: bdg dom a11y query, e.g. role=textbox, lists its elements by index …` (JSON `shadowRootMode: "closed"`)
- Sizes are the rendered border box (`292x39`); `--props height` gives the CSS value, which for `box-sizing: content-box` excludes padding and border (`height: 18px`). With `--viewport 1280x800`, a page with a vertical scrollbar has 1265 px of room: the scrollbar takes the rest
- `--props` with a shorthand whose sides differ (`border` with only a bottom line) gives each side: `border: top 0px none … / bottom 1px solid …`
- Values: colors as hex (`#rrggbb`, `#rrggbbaa`; `lab()`/`oklch()`/`color()` from Tailwind v4 converted), lengths in px without the unit, rounded to 0.1. Values that change nothing (0, `none`, `transparent`, `normal`) are left out; custom properties, logical duplicates and `currentColor` echoes are never listed (`--props --brand` reads one; `(not set)` when no rule sets it; `--props '--*'` lists every custom property the element has, its own and inherited, and `--props '--bs-btn-*'` those with a prefix)
- Secrets are never shown: hidden inputs and the fields `dom query` masks (passwords, card and one-time-code fields, fields with a secret field name) have no value or placeholder text from their content
- Elements in open shadow roots, same-origin iframes and same-process cross-origin frames work like with the other DOM commands. `display: none` elements are still inspected (`[not rendered]`, no box). Not found exits 83; a stale cached index exits 87; an unknown `--props` name exits 81 with a suggestion
- **hints** (by default): declarations on the element that have no effect, why, the fix and where they are: `justify-content: center has no effect: display is block → use display: flex or grid on this element · in #hero (app.css:24)`. Checked: flex/grid container properties without flex or grid, item properties (`flex-grow`, `align-self`, `order`, grid placement) when the parent is not flex or grid, offsets and `z-index` on static elements, sizes and vertical margins on inline elements, `vertical-align` on blocks (`display is flex (inline-flex blockified: a flex item)` when a flex item turned the declared inline display into a block one), `text-overflow` without `overflow: hidden`, `float` in a flex or grid container, `object-fit` on non-replaced elements, `align-content` on single-line flex containers, and `var()` of a custom property that is not set (nor its fallback): when the page sets it elsewhere the hint says where (`--variant-textBg is set only by .btn:hover, which does not match now`, `only in @keyframes detect-scroll`, `set to inherit by :root, and nothing above gives it a value`), else it names a similar one that is set (`did you mean --brand? it is set`), and form controls drawn in the browser's font while the parent uses another (`font-family: Arial is the browser's: form controls do not inherit the font (the parent uses Inter) → add font: inherit`). `hints none` means the check ran and found nothing. Declarations that restate a default (`vertical-align: baseline`, `margin-top: 0` from a reset) are not flagged, nor sizes and margins in a vertical `writing-mode`. A shorthand is flagged when none of its parts has an effect, and `margin` also when only its vertical parts do nothing (`margin: 8px 12px has no effect on margin-top, margin-bottom: display is inline`; JSON `only`); `gap` on a multi-column block still spaces the columns. In `--why`, a winner that has no effect says so (`✓ -40px  .tip (…) (no effect: position is static)`), an invalid `var()` says what applies instead (`(falls back to the initial value)`), and `--rules` shows a blockified display (`display inline-flex = flex (blockified)`). Only the element's own author declarations count (not the browser's, not inherited ones). `--no-hints` skips them
- **rules** (`--rules`; with `--props`, for those properties only): for each shown property set by the page's CSS, the value as written (`= #0d6efd` adds the computed value when it uses `var()`), the selector and file position (`bootstrap.min.css:5:53709`: line, plus the column in minified one-line files; `<style> in page:12` for inline stylesheets, `style attribute`), the `@media`/`@container` condition, the cascade layer, `(inherited from the parent)` or `(inherited from N levels up)` and `over …` the rules it beats. Sides one declaration sets are one row (`padding 4px 8px`, `border-width 0px` from `* { border: 0 solid }`, `border 2px solid var(--line)`); browser defaults are not listed
- **why** (`--why <property>`; only the header, hints and the answer are shown): the computed value, then every declaration of that property on the element, highest precedence first: `✓` the one that wins (or the ancestor's it inherits), `✗` the ones it beats, browser defaults included. Each rule shows its selector's specificity (`[0,2,0]`: ids, classes, types), which with order and layers decides between rules. A declaration with `var()` shows its substituted value (`✓ var(--bs-btn-bg) = #0d6efd  .btn (bootstrap.min.css:5:53709)`), or `invalid: --x not set` when a custom property it needs is missing; the `in` line under the winner shows its rule as written (`in .card .btn { background: #9db8ff; }`, or `in style="…"`; for a long minified rule its selector and that declaration: `.btn { … background-color:var(--bs-btn-bg); … }`), and indented lines under it say where its custom properties are set, following ones set from others up to `:root` (`--bs-btn-bg: #0d6efd  .btn-primary (…)`). For an inherited value, the rules the ancestor's winner beat are listed too. Rules for the element that set the property under a `@media` or `@supports` condition that does not apply now are listed last (`- 40px  .resp @media (max-width: 600px) (does not apply now)`), for responsive checks. A shorthand (`--why padding`, `--why transition`, any shorthand the browser knows) gives one answer when one declaration sets all its longhands (`✓ padding: 6px 12px`; the computed value as the browser writes the shorthand), else one per longhand. A name that is not a CSS property exits 81 with the closest one (`--why colour` → `Did you mean: color?`). Inherited properties (`color`, `caret-color`, `overflow-wrap`, SVG `fill`, …) come from the nearest ancestor that sets them; a custom property registered with `inherits: false` does not. For a selector list (`h1, .title`) the matching selector with the highest specificity is named. The cascade is computed by bdg from Chrome's matched rules: origin, `!important`, the style attribute, layers (unlayered rules over layered ones, reversed for `!important`), then specificity and order; shorthands and logical properties count for their longhands
- The matched rules are read within 1 s (5 s with `--rules`/`--why`); on pages with huge stylesheets that take longer, or when Chrome cannot report them, the output says the CSS rules were not read (`cascade: "timeout" | "failed"` in JSON) and the rest is shown. After one such timeout, later default inspects on the same page do not wait for the hints and say `hints skipped: this page's stylesheets are slow to read (--rules waits 5 s)` (`cascade: "skipped"`) until a read is fast again, a stylesheet changes or the page navigates. Rules that took over 300 ms to read are reused for up to 5 s; any bdg command that may change the page (click, fill, key, scroll, eval, navigation, emulation, `bdg cdp`) or a stylesheet or DOM change clears them. Changes made outside bdg within those 5 s (typing or clicking in a headed window) can still show the previous rules; `--no-hints` does not read them, and an inspect run again after 5 s reads fresh ones

**JSON (`data`):** `{ selector, count, index, picked?, element, content?, placeholder?, context?, rect: { x, y, w, h, content? }, visibility: { notRendered?, hidden?, offscreen?, coveredBy?, coverTransparent?, masked?, shownBy? }, colorScheme?, box?, layout? (incl. sizing: { w, h: hug|fill|fixed }, parent), text?, fills?, opacity?, blend?, strokes?, radius?, outline?, effects?, fx?, state?, pseudo?, children?: [{ element, x, y, w, h, layout?, text?, count?, children?, childCount?, hiddenChildren? }], hiddenChildren?, moreRows?, all?, props?, hints?: [{ kind: inactive|unset-variable|not-inherited, property, value, reason, fix, source }], rules?: [{ property, value, computed?, source, rule?, overrides?, inherited?, important?, layer?, condition? }], why?: [{ property, computed, chain: [{ value, via?, resolved?, unset?, source, rule?, specificity?, status: applied|overridden|inherited, important?, layer?, condition? }], variables?: [{ name, value, source, inherited? }] }], cascade?: 'timeout' | 'failed' | 'skipped' }`. Names follow Figma (fills, strokes, effects, sizing), numbers are numbers, so the output can be compared field by field with a design from the Figma MCP server: see [Checking a page against a Figma design](FIGMA_DESIGN_QA.md). Tree rows have `x`/`y` relative to the parent's border box, like Figma's position in a frame.

### Page-Wide Audits

```bash
bdg dom audit                          # Every check below
bdg dom audit contrast                 # Text below WCAG AA, weakest first
bdg dom audit contrast --wcag AAA     # ... below AAA
bdg dom audit overflow                 # What scrolls sideways, cut-off text, scaled images
bdg dom audit layers animations        # Fixed/sticky elements, running animations
bdg dom audit a11y                     # Missing alt text and names, heading order, landmarks, duplicate ids
bdg dom audit --limit 50 --json        # More findings per check, as JSON
bdg css search "oklch("                # Rules that use a text, in every stylesheet
bdg css search -- --brand              # A text that starts with - goes after --
```

`dom audit` walks the rendered elements of the page once (open shadow roots included, at most 20000), reads the accessibility tree for `a11y`, and reports per check:
- **contrast**: every element that draws text of its own, below the level (`--wcag AA`, the default, or `AAA`; large text — 24px, or 18.66px bold — needs less), weakest first with the ratio, the text and background colors (composited like `dom inspect`: translucent ancestors, the page canvas), the size, `(faded: opacity 0.4)` and `(out of view)`. Text whose contrast cannot be measured exactly is not listed as failing but counted (`(+12 more may be below it but cannot be measured …)`, JSON `uncertain`): a background image or gradient behind it, blend modes and filters, content painted behind or on top of text in view (hit-tested like `dom inspect`, `pointer-events: none` layers included), and for text out of view an image or background-image element under its center, or ancestors that paint no background below `body`. Gradient text (`-webkit-text-fill-color: transparent`, also inherited) is skipped. The header says how many of how many fail.
- **overflow**: whether the page is wider than its viewport (it scrolls sideways) and the elements reaching past the right edge, farthest first (content inside a horizontal scroller is left out); text that is cut off (`ellipsis`, line `clamp`, `clip` by `overflow: hidden`; visually-hidden 1px text is left out); images drawn with fewer pixels than the screen needs (`upscaled 1.5x`, counting the pixel ratio) or with another aspect ratio (`distorted`, unless `object-fit` crops). Identical findings are grouped (`×5`).
- **layers**: `position: fixed` and `sticky` elements with their `z-index`, viewport position and size.
- **animations**: running CSS animations, transitions and Web Animations, with duration, iterations and whether scrolling drives them. Animations scripts draw on a `<canvas>` cannot be seen; visible canvas elements are counted (`(+ 1 canvas element: …)`, JSON `canvases`).
- **a11y** (part of the default run; not a full WCAG engine): rules over the computed accessibility tree, so `aria-label`, `aria-labelledby`, `<label>`, `title` and text content count as names (the page, open shadow roots and same-origin iframes; `alt=""`, `role="presentation"`, `aria-hidden` and hidden elements are not flagged). `img-alt`: `<img>` and `role="img"` without an accessible name (an inline `<svg>` is flagged only with `role="img"`; an unnamed image anywhere inside a named button or link is not flagged). `control-name`: inputs, selects, buttons, links and other controls without a name (icon-only buttons; a placeholder counts as a name, as Chrome computes it, so a placeholder-only input is not flagged). `heading-order`: no h1, a second h1 (a note), a level skipped going down (iframes are checked for the two name rules only). `landmarks`: no `main`, and one summary of how many elements hold text outside any landmark. `duplicate-id`: every element that shares an id with another in the same tree (count and listed elements agree). `aria-reference`: `aria-labelledby`/`aria-describedby` naming an id that does not exist. Text outside landmarks leaves out skip links (a same-page `href="#…"` link) and hidden text. Each rule has a count, up to `--limit` elements with a selector for `bdg dom a11y describe <element>` or `bdg dom get <element>` (page-level findings use `body`; an element no selector finds alone, in an iframe or one of several alike in a shadow root, gets `<tag#id>` (not a selector) and `(no unique selector: find it with bdg dom a11y query)`), and a fix hint. While a modal dialog (`aria-modal`) is open Chrome hides the rest of the page from screen readers: only the dialog is checked, headings and landmarks are not reported, and a note names the dialog (JSON `a11y.modal.element`); close it and run again. Findings never change the exit code (0): gate on `data.a11y.rules[].count`. `--limit` is 1 to 500 (not 0 for all), and each listed element costs one selector lookup, so a high limit on a page with thousands of findings takes seconds. A page still loading says so (`loading` in JSON). Names are never printed, so a password field's value cannot leak.

`--limit <n>` lists the first N findings per check (default 20; the rest are counted). Follow up on a finding with `bdg dom inspect <element>` (`--why color`, `--rules`). JSON: `{ checks, walked, capped?, contrast?: { wcag, checked, failing, items: [{ element, text, ratio, color, background, size, weight, inView, approximate? }] }, overflow?: { pageWidth, viewportWidth, scrollsSideways, wide, truncated, images }, layers?, animations?, canvases?, loading?, a11y?: { modal?: { element }, rules: [{ id: img-alt|control-name|heading-order|landmarks|duplicate-id|aria-reference, count, elements: [{ element, detail }] }], truncated? } }`. `a11y` is new in the default run: `--json` gains `data.a11y`, human output an `A11y:` section.

`css search <text>` finds a text (case-insensitive) in every stylesheet of the page, cross-origin ones included (Chrome reads their text, which page scripts cannot), and prints each match's place (`app.css:12`, `bootstrap.min.css:5:52628`, `<style> in index.html:40`) and the rule around it. Use it for "where is `--brand` set", "which rules use `oklch(`" or a class's rules across files.

### Waiting for Elements

`dom click` and the other actions wait for the requests they start, not for results a page shows later (timers, spinners, animations); `click` and `press-key` say when the page was still changing as they returned (`⚠ Element Clicked (page still changing)`, see below). `bdg dom wait` waits for those instead of `sleep` loops:

```bash
bdg dom wait "#finish" --visible              # A match becomes visible (timer-based loading)
bdg dom wait ".toast" --text "Saved"          # A match contains the text (case-insensitive)
bdg dom wait "#loading" --gone                # Nothing matches any more (--visible: nothing visible)
bdg dom wait 'li:has-text("Buy milk")'        # Selector filters work too (:has-text, :text-is, :visible)
bdg dom wait "#app" --load                    # ...and document.readyState is complete
bdg dom wait --load                           # Only the page load
bdg dom wait "#result" --timeout 30000        # Default 10000 ms; up to 600000
```

**Output:**
```text
✓ div#finish visible after 5.1s
```

- Selectors reach open shadow roots and same-origin iframes, like the other DOM commands; an invalid selector exits 81
- The page is watched (DOM mutations, plus a 100 ms poll for style changes the mutations do not show) and answers as soon as the matches change; a navigation during the wait continues it on the new document
- Already met: returns at once (`after 0.0s`). `--gone` needs two snapshots in a row of the same document without matches, once it is no longer `loading` (about 50 ms when nothing matches already), so the empty document right after a navigation does not count
- `--text` needs a selector (`body` searches the whole page); hidden elements match by their text nodes, as with `:has-text`
- `--load` on a page that is Chrome's error page (the load failed: refused, DNS, TLS, redirect loop, ...) exits 80 with `Could not load <url>: net::…` instead of `✓ Page loaded` (#860); Chrome's certificate warning (`ERR_CERT_*`) exits 0 with `⚠ Chrome shows a certificate warning for <url>: net::ERR_CERT_…` and no `✓` (JSON `data.certificateWarning`, `warnings`)
- Timeout: exit 102 with what the page showed last and a next step, e.g. `Timed out after 10s waiting for div#finish to be visible (last seen: 2 matches, none visible)`, then `The matches are hidden; see why with bdg dom layout 'div#finish'`
- Timeout while `document.readyState` is not `complete` and requests are running: the next step names them like the start warning (`The page is still loading; waiting on: GET localhost:8765/hang.js (pending 2s) and 2 more (all of them with bdg peek); allow more time with --timeout <ms>`; at most 3 are named, the longest-running load-blocking ones first). `--json` adds the top-level envelope fields `pendingRequests: [{ method, url, resourceType?, pendingMs }]` and `pendingCount` (next to `error`, `exitCode` and `suggestion`; URLs masked like start's) (same shape as `data.loading`); with no request running the text stays `see the requests it waits on with bdg peek`

**JSON (`data`):** `{ selector?, text?, visible?, gone?, load?, elapsedMs, count, textCount?, visibleCount, readyState }`

### JavaScript Evaluation

Execute JavaScript in the page context.

```bash
bdg eval "document.title"                     # Evaluate expression
bdg eval "document.querySelector('h1').textContent"
bdg eval "document.querySelector('.price').textContent" --raw   # A string result as is, no JSON quotes
bdg eval --json                               # JSON output with full Runtime.evaluate response
```

The script runs like the DevTools console (REPL mode: top-level `await` works, and the value of the last expression is the result, also after declarations: `const t = 1; t` prints `1`), in a block of its own. Its top-level `const`, `let` and `class` are gone after the call: running the same script again works, and they never clash with the page's own globals, a later `bdg cdp Runtime.evaluate` or a script the page loads later. What stays on the page as a global: `var` and function declarations, assignments to undeclared names in sloppy code, and `window.x = …`. A script that starts with `"use strict"` (after comments, too) runs in strict mode, where function declarations stay in the block too; a `return` at the top level is a SyntaxError (exit 91) as before. Console messages and errors from the script name it `bdg-eval`. The line and column are the script's own in `bdg console` (`→ bdg-eval:1:9`, also in stack traces) and in the errors `eval` reports (`at bdg-eval:1:7`); a stack the script reads itself (`new Error().stack`) counts one line more, for the block's opening line. A script that does not parse on its own (including one whose `}` would close the block) is run as written, so it fails with its SyntaxError (exit 91), and a SyntaxError says where it is (`SyntaxError: Unexpected token ')'` then `at bdg-eval:2:1`). A name declared twice in the script (or a `var`/function named like one of the page's top-level `let`/`const`/`class`) still exits 91 with `Identifier 'x' has already been declared`.

Human output prints a string result as is (`My Page`, not `"My Page"`) unless that would read as
another value: the empty string, `undefined` and strings that are valid JSON (`"42"`, `"[1,2]"`) stay
JSON-quoted. Other values are printed as formatted JSON (`undefined` for no value). `--json` keeps the value in `data.result`.
`--raw` drops that quoting: a string result prints as is even when it would read as another value
(`40.00`, `42`, `undefined`, `{"a":1}`), so a script gets the value without stripping JSON quotes.
Other types, and `--json`, are unchanged.

Long values are cut: human output prints the first 20000 characters followed by `… N more chars (use --full)`. In `--json`:

- a string result over 20000 characters is cut with `truncatedFrom` (its original length)
- an array result lists its first 100 elements, with `count` (all of them) and `omitted`: `{ "result": ["0", "1", …, "99"], "count": 20000, "omitted": 19900, "type": "object", "subtype": "array" }`
- an object or array whose JSON is still over 20000 characters is given as the first 20000 characters of its JSON text (`result` is then a string; `type` stays `object`), with `truncatedFrom` (the length of the whole JSON text of the copied value, see below) and, for an array, `count`. A string `result` with `truncatedFrom` while `type` is `object` is such a JSON-text start, not a string the script returned: `{ "result": "[\"<html><head>…", "count": 20005, "truncatedFrom": 2045247, "type": "object", "subtype": "array" }` (`[...document.querySelectorAll('*')].map(e => e.outerHTML)` on a page with 20000 elements: 23 KB, 3 MB with `--full`)

`--full` prints the whole value (`bdg eval document.documentElement.outerHTML --full` is about 3.6 MB on Wikipedia) and copies objects and arrays with every entry. Without `--full`, objects and arrays are copied from the page with at most 1000 entries each (the rest as `"…"`) and 20 levels, so `truncatedFrom` of a longer array is the JSON length of that copy; `count` is still the length of the array in the page.
`--full` returns at most 50 MiB of output: the UTF-8 bytes of a string result, or of the JSON text of an object or array measured as the indented JSON (2 spaces) the human output prints, also with `--json`, so a result whose compact JSON is 25-50 MB can be refused. A result too large to serialize at all (past about 512 MiB of JSON) is refused the same way (`too large to measure`). A larger result exits 81 (`INVALID_ARGUMENTS`) with `The result is 200.0 MiB, over the 50 MiB limit of eval --full` and a suggestion to return a slice or a summary (`.slice(0, 1000)`, `.length`), plus dropping `--full` when the result arrived whole (then only its first 20000 characters print); `--json` has the usual error envelope. The daemon measures every result before it goes to the CLI (a Map or Set, a typed array, a page that replaced built-ins, multibyte text included); for objects and arrays the page also stops copying early at a lower-bound count (message then ends `(copying stopped at 50.0 MiB)`), so a huge value is not built. Without `--full` the preview works for results Chrome can send; one over 256 MiB is refused: an object whose strings add up to it exits 81 in under a second, a string or Map that big exits 102 after about 15 s (see below).

**Shell Quote Handling:**

JavaScript expressions with quotes require careful escaping. If you see a SyntaxError, the shell may have stripped quotes.

```bash
# Recommended: Use single quotes around the script
bdg eval 'document.querySelector("h1").textContent'

# If script contains single quotes, use double quotes outside
bdg eval "document.querySelector('h1').textContent"

# For complex scripts, use heredoc
bdg eval "$(cat <<'EOF'
(() => {
  const el = document.querySelector("input");
  return el ? el.value : null;
})()
EOF
)"
```

When errors occur, bdg shows the script as received to help diagnose shell escaping issues:
```text
Error: ReferenceError: input is not defined
Script received: document.querySelector(input).value

Shell quote damage detected:
  querySelector(input) - quotes stripped by shell

Try: bdg eval 'document.querySelector("input")'
```

**Limits and failures:**

- A script still running after 20 s is terminated (exit 102)
- A page that does not answer because a navigation waits for the server (a link click, a form submit, a script's `location.href=` or `bdg page navigate --no-wait` to a URL that never answers) is not busy: the eval exits 102 with `The page is not answering: it is still waiting for the server to respond to <url>` (the URL as other output shows it, secret-named parameters masked), and no script is terminated. A script that really keeps the page busy while a navigation is pending gets the same message: the navigation is the cause Chrome shows first
- A page paused in the debugger (a `debugger;` statement or a breakpoint while the `Debugger` domain is enabled, e.g. by `bdg cdp Debugger.enable`, or DevTools) exits 85 (`RESOURCE_BUSY`; exit 102 with a "result too large" message before, #857): `The page is paused in the debugger, so the script cannot run`, suggesting `bdg cdp Debugger.resume`. A page already paused fails at once; one that pauses during the eval fails about 0.3 s after the pause. `bdg cdp Runtime.evaluate` is not changed
- Ctrl-C (or SIGTERM) while the script still runs stops it on the page (also in a `--frame` iframe): exits 130 with `The script was stopped on the page if it was still running; changes it made before the stop may remain; check with bdg peek before repeating it`, and the next command answers at once instead of waiting out the 20 s limit. The daemon stops it about half a second after the CLI goes away, unless the page answers by then (a script waiting on `await`, or one that already finished, is left alone); a script queued behind another terminal's running eval is stopped only once that eval has finished or only waits at a top-level `await` (its synchronous part is over), so the other eval is never stopped by it, and an earlier eval that waits for a timer or a request does not hold up the stop. A script counts as awaiting only for a top-level `await` (V8 compiles it to tell): `await` in a string, comment, regex or nested function does not count
- An awaited or returned promise that does not settle within 20 s exits 102 with "The awaited promise did not settle within 20s" (nothing was busy). A script without a top-level `await` whose result Chrome cannot send (about 256 MiB and more) also exits 102 after about 15 s (the page is asked once a second whether it still answers, and the answer gets 12 s more to arrive; with `--full` the same result exits 81 as over the 50 MiB limit), with "The script ran, but Chrome could not send its result: it is probably too large to send"; return a slice or the `.length`, or keep the data in the page and read it in parts of under 50 MiB with `--full` (`bdg eval '(window.data = <expression>, window.data.length)'`, then a string as `bdg eval 'window.data.slice(0, 10000000)' --full`: 10 million characters, fewer for multibyte text; a Map by its keys first (`bdg eval '[...window.data.keys()]'`), then one value as `bdg eval 'window.data.get(KEY).slice(0, 10000000)' --full`; until the page navigates). An object whose strings add up to over 256 MiB (counted on the page in characters, a lower bound; Chrome's own limit is on the serialized answer, so non-ASCII text hits it sooner: about 60 million `é` already exits 102, an object of it after the same wait; also on a page that replaced built-ins) exits 81 in under a second with "The result is too large to send: over 256 MiB" instead of timing out
- A page that navigates while the script runs (`location.href = …; await …`) exits 83 with "The page navigated while the script ran": the result is lost with the old document. A tab closed while the script runs exits 83 with "The page was closed while the script ran"
- A returned promise that rejects (`bdg eval 'Promise.reject(new Error("x"))'`) exits 91 with its error. Chrome logs it as "Uncaught (in promise)" before bdg attaches its handler, then revokes the report once it does; the console collector drops revoked reports as DevTools does, so the rejection bdg reported leaves no console error. Rejections nothing ever handles stay in `bdg console`; one the page itself handles late is dropped like in DevTools
- The check whether a script's top-level `const`/`let`/`class` can go in a block compiles it with the daemon's Node V8 (#751): syntax newer than that Node understands (e.g. `using` declarations on Node 22) does not parse there, so the script is sent unwrapped and its top-level `const`/`let` stay on the page as globals.
- A synchronous `throw` in a script is reported in the eval's own output only (exit 91, the message and the `bdg-eval:L:C` position); unlike an error the page's own code logs, it does not appear in `bdg console` (#751).

**Iframes (`--frame`):**

`--frame <frame>` runs the script in one iframe's main world (its own `window`,
`document` and page globals), including cross-origin iframes that Chrome runs in
a separate process. List the frames first:

```bash
bdg dom frames                                    # [0] http://localhost:3000/widget  name=widget  same-origin
                                                  # [1] https://pay.example/  #checkout  cross-origin, out-of-process
                                                  #   [2] about:blank  same-origin  (nested in [1], same origin as it)
bdg dom frames --json                             # { frames: [{ index, url, name?, id?, origin, crossOrigin, outOfProcess, parentIndex? }], readyState? }

bdg eval --frame 1 'document.title'           # By index (0-based; the main page is not listed)
bdg eval --frame checkout 'location.href'     # By name or id attribute of the <iframe> (exact match first)
bdg eval --frame pay.example 'window.config'  # By part of the name, id or URL (case-insensitive)
```

- Human output prints `Frame: <url>` on stderr (hidden with `-q`), so stdout is only the value and pipes into `jq`; `--json` adds `"frame": "<url>"` to `data` (`"frame": ""` for a frame without URL; human output shows `Frame: (no URL)`)
- Everything else works as in the page: top-level `await`, awaited promises, JSON-safe values, 20 s limit, exit 91 when the script throws; a busy frame is reported as "The frame was busy…" (102)
- Several matching frames exit 81 and list them; no match exits 83 and lists all frames
- An index is checked against the last `bdg dom frames` listing: when the frame at that index is another one now (an iframe was added, removed or moved, or the page navigated), `--frame <n>` exits 87 with "Frame index n is stale…" instead of running in the wrong frame; re-run `bdg dom frames`, or pick the frame by name, id or URL. Without a previous listing, an index is used as it is
- Frames are listed in the document order of their `<iframe>` elements (open shadow roots included, a shadow root's content before its host's children), nested ones depth-first (indented below their parent; `parentIndex` in JSON), out-of-process frames at their element's place. Indices stay the same as long as the page's iframes do. Human output shortens URLs over 100 characters and shows `(no URL)` for frames without one; JSON has the full URL
- `origin` is the origin the frame's scripts run with (from its execution context): srcdoc and about:blank frames inherit their parent's, data: URLs and `sandbox` frames without `allow-same-origin` are opaque (`"null"`). `crossOrigin` is true when the page cannot reach the frame's document (`contentDocument` is null): a different or opaque origin
- Frames added or removed while the page is listed are skipped. A frame that navigates or is removed while the script runs (or between the lookup and the run) exits 83 ("The frame navigated while the script ran" / "The frame was removed before the script finished", or "The frame navigated or was removed…" when its parent does not answer within 2 s); re-run `bdg dom frames`. A busy out-of-process frame is checked and stopped through the session's own connection; if its scripts cannot be stopped, the 102 error says so instead of calling the frame usable

### Form Discovery

Discover forms on the page with semantic labels, current values, validation state, and suggested commands.

```bash
# Basic discovery (auto-selects most relevant form)
bdg dom form

# JSON output for programmatic use
bdg dom form --json

# Show all forms on page
bdg dom form --all

# Quick scan (names, types, required only)
bdg dom form --brief
```

Forms shown in an open dialog (`dialog[open]`, `aria-modal`, a dialog role, or a modal without them: a fixed or absolute overlay with a z-index above 0 or a backdrop whose class names a modal or dialog, or a fixed overlay over half the viewport that has a z-index above 0 or lies over other page content at the viewport centre; static wrappers and fixed app shells holding the whole page are not dialogs) are listed first, marked `(in dialog)`, then other visible forms, then hidden ones, marked `(hidden)` (JSON: `hidden`, `inDialog` on forms and in `otherForms`). Indices follow this order, so `bdg dom fill 0` fills the first field listed. Hidden fields (not rendered or visibility-hidden, also through an ancestor) are now listed, flagged with the status `hidden` (`hidden: true` in JSON; they used to be left out), and a form counts as shown when any of its fields or buttons is; filling one by index works but warns (`The field is hidden; a user could not fill it`), and so does filling a field behind an open modal dialog.

Forms are told apart by selector, method and action (#881): each form shows its selector (`#save` when it has a unique id, else `form[name="…"]` or a path such as `body > div > form`) and its method and action (secret query values masked, the action as the browser resolves it: absolute), on a line under the header of a shown form and in parentheses after the field count in "Other forms" (`Form 1: "Partner portal" - 1 field(s) (#export, GET http://…/export)`). JSON adds `selector` to the forms and in `otherForms`, and `action` and `method` in `otherForms`; `name` is unchanged, so forms under one heading still share it: use `selector` to tell them apart. `selector` is printed bare (`#export`, not `form#export`) and only when bdg's selector search (document, open shadow roots, same-origin iframes) finds exactly that form: it is absent for a form whose selector would match another element (two identical forms in shadow roots), for a form-less field group, and the form stays addressable by its field indices and `shadowHost`.

Forms and form-less fields in open shadow roots (nested ones included) are listed too, marked `(in shadow root of <x-login>)` (JSON: `shadowHost` on forms and in `otherForms`); their labels are read in the field's own root, and their indices work with `dom fill`, `dom click` and `dom submit`. A field in a component's shadow root (an `sl-input` in a light DOM form) belongs to the form around the component. Fields in closed shadow roots cannot be listed: a defined custom element whose closed shadow root holds a field is named instead (`Note: <x-vault> has a closed shadow root with form fields; …; reach them with bdg dom a11y query role=textbox, then bdg dom fill <index> <value>`, JSON `closedShadowHosts`; the first 50 custom elements without an open shadow root are checked). Fields of same-origin iframes are not listed: when the main document has no form or field (open shadow roots included), `dom form` exits 89 naming the iframe; otherwise a note names it next to the forms listed (`Note: an iframe holds form fields dom form does not list: <url>; …`, JSON `formsInFrames`).

Known limits of `dom form` (#644): fields outside any `<form>` are listed only when the page has no form (or they sit in a shadow root); once a page has a form, loose fields (a table of inputs next to a search form) are left out, also with `--all`, and `dom query` or `dom a11y query role=textbox` finds them. A label that is not written in the page (no `<label>`, `aria-label`, `aria-labelledby`, placeholder or title) is guessed from the field's `name` (`name=email` is listed as `Email`) and is not marked as guessed. A form's name is guessed too, from its `aria-label`, a heading near it, its fields (a password field makes it `Login`) or the page title, and is not marked as guessed: do not search the page for it, use the form's `id` or `action`. An `<input type="image">` is listed as a submit button named by its `alt`.

Form markup errors Chrome reports (see Chrome Issues under `bdg console`) are shown under the field at fault (`      ⚠ Duplicate id on form fields: labels and autofill reach only the first`, JSON `issues` on the field). Errors of elements that are no listed field, such as a label whose `for` matches no id, are listed after the forms (`Form markup issues (Chrome):`, JSON `formIssues` with `text` and `elements`), and so are errors of fields in forms not shown without `--all` (`• Duplicate id … → Second pet [4] (in form 1, hidden; --all lists it)`, JSON `form`). Elements a single-page app removed since Chrome reported them are left out, and an error with none left is not listed.

**Human Output:**
```sql
FORMS DISCOVERED: 1
══════════════════════════════════════════════════════════════════════

Form: "Create Account" (step 2 of 3)
──────────────────────────────────────────────────────────────────────
   #  Type         Label                    Value                Status
──────────────────────────────────────────────────────────────────────
   0  email        Email address*           empty                required
   1  password     Password*                empty                required
   2  password     Confirm password*        empty                required
   3  checkbox     Newsletter               unchecked            ok
   4  checkbox     Terms & Conditions*      unchecked            required
──────────────────────────────────────────────────────────────────────
   5  button       Back                     (secondary)          enabled
   6  button       Create Account           (primary)            enabled
══════════════════════════════════════════════════════════════════════
Summary: 0/5 fields filled | 4 required fields empty: Email address, Password, Confirm password, Terms & Conditions | NOT ready (no fields filled)

Remaining:
  bdg dom fill 0 "<value>"                   # Email address
  bdg dom fill 1 "<value>"                   # Password
  bdg dom click 4                            # Terms & Conditions
```

**JSON Output Structure:**
```json
{
  "formCount": 1,
  "selectedForm": 0,
  "forms": [{
    "index": 0,
    "name": "Create Account",
    "step": { "current": 2, "total": 3 },
    "fields": [...],
    "buttons": [...],
    "summary": {
      "totalFields": 5,
      "filledFields": 0,
      "requiredRemaining": 4,
      "emptyFieldLabels": ["Email address", "Password", "Confirm password", "Newsletter", "Terms & Conditions"],
      "readyToSubmit": false,
      "blockers": [...]
    }
  }]
}
```

**Key Features:**
- **Semantic labels**: Extracts labels from `<label>`, `aria-label`, `placeholder`, etc.
- **State detection**: Shows current values, checked/unchecked state
- **Validation**: Detects HTML5 and custom validation errors. A secret field's native error (`validation.message`, `summary.blockers[].reason`) is its validity state, `tooShort: at least 8 characters`, `valueMissing`, `patternMismatch`…, not the browser's text, which says how many characters the value has
- **Custom components**: Flags non-native inputs with interaction warnings
- **Ready-to-use commands**: Shows exact commands to fill each field
- **Readiness**: a radio or checkbox group (same name) counts as one field, filled when any option is checked. Required means the `required` attribute, `aria-required="true"`, or a label with a standalone `*` (`Name *`, `* Name`, or an element of its own holding `*`; a footnote star such as `Terms*` does not count). The form is `READY to submit` only when every required field is filled, nothing is invalid, the submit button is enabled, and at least one field is filled (an untouched form is `NOT ready (no fields filled)`); when no field is marked required the empty ones are named (`READY to submit (no field is marked required; empty: Last Name)`). A form without visible, editable fields (e.g. a search form whose only input is hidden) says `Summary: no visible fields to fill (1 hidden)` instead of a readiness. In JSON, `summary.readyToSubmit` is `false` for an untouched form (it used to be `true` when no field was required) but stays `true` for a form with `summary.totalFields: 0` (nothing on it blocks a submit), so check `totalFields` first; the field counts (`totalFields`, `filledFields`, ...) count a choice group once, and `emptyFieldLabels` names the empty fields
- **Primary button** (a heuristic): at most one button is `(primary)`. A button whose label starts with a cancel, back or delete word never is (Cancel, Reset, Back, Previous, Close, Clear, Discard, Delete, Remove, Abbrechen, Zurück, Annuler, Retour, Cancelar, Volver, Annulla, Indietro, Anuluj, Wstecz), nor a reset button. Then, in order: a button written as a submit button (`type="submit"`, `<input type=submit>`); among the form's untyped `<button>`s (each submits the form) the one styled as primary (`primary`, `btn-primary`, `btn_primary`, `submit` classes), else the last one; else any button styled as primary. Buttons outside a `<form>` submit nothing, so only their style counts

**Workflow Example:**
```bash
# 1. Discover form structure
bdg dom form --json | jq '.data.forms[0].summary.readyToSubmit'

# 2. Fill required fields using provided indices
bdg dom fill 0 "user@example.com"
bdg dom fill 1 "SecurePass123"
bdg dom click 4                              # Accept terms

# 3. Check progress
bdg dom form

# 4. Submit when ready
bdg dom click 6                              # Primary submit button
```

### Form Interaction

Interact with page elements using real mouse and keyboard input. All interaction commands automatically wait for network stability after the action (disable with `--no-wait`).

JavaScript dialogs (`alert`, `confirm`, `prompt`, `beforeunload`) are answered as they open so they never block a session: accepted by default, `prompt()` with its default value (`prompt('City?', 'Paris')` gets `Paris`, as pressing OK gives; `""` when it has none). `bdg <url> --dialog dismiss` makes Cancel the session default; `bdg attach` dismisses by default (your own browser) and takes `--dialog accept|dismiss` too. A DOM action (`fill`, `click`, `hover`, `submit`, `press-key`, `scroll`) answers the dialogs it opens with its own `--dialog accept|dismiss` and `--prompt-text <text>` (which accepts prompts with that text); its choice applies while it runs, its network wait included, and resets when it returns, so a dialog a page timer opens later gets the session default. Actions run one at a time, so the choice never reaches another action (a `eval` or `cdp` call running at the same moment shares it). `beforeunload` is accepted unless the action itself has `--dialog dismiss`, which cancels the navigation. `--dialog` is read in any case; an unknown value exits 81 with `Did you mean: dismiss?` (also for `cancel` and `no`; `ok` and `yes` suggest `accept`); `--prompt-text` with `--dialog dismiss` exits 81.

Dialogs an action opened are listed in its result (and dialogs answered during a page load in the output of `bdg <url>` and `page navigate`/`reload`/`back`/`forward`), `Dialog: confirm() dismissed: "Sure?"` or `Dialog: prompt() accepted: "Name?" (answered "Ada")` (JSON `data.dialogs: [{ type, message, answer: "accepted" | "dismissed", promptText? }]`, `promptText` for accepted prompts), and every dialog also appears in `bdg console` (`confirm() dialog dismissed: "Sure?"`).

The network wait watches requests from before the action, so a request an event handler sends right away (`onclick = () => fetch(...)`) is waited for: the command returns once no request has been running for 150 ms, or after 2 s with the rest still running (a click that starts a navigation to a slow page returns after 2 s with the page request pending).

DOM actions (`fill`, `click` incl. `--double`/`--right`, `hover`, `press-key`, `submit`, `scroll`) also report the network requests they triggered: every request, and every WebSocket connection (`GET ws://… → 101`), that started after the action began and before the command returned (after its usual stability wait; no extra waiting). Requests still running then are shown as pending, and ones whose response arrived while the body still loads (EventSource streams, slow downloads) as `200 (loading)` (`"loading": true` in JSON); `data:`/`blob:` URLs and CORS preflights are left out. Human output lists documents, XHR/fetch, EventSource, WebSocket, ping and CSP-report requests, every request that is not a GET (e.g. a `sendBeacon` POST typed `Other`) and assets that failed first, up to 10 rows, under `Requests during the action (N):` with N the total; requests with the same method, host and path (the query string ignored) share one row, `POST 127.0.0.1:8080/event ×8 → 501` for eight beacons (`POST …/event → 200 ×6, 501 ×2` when their statuses differ, no durations; the `... and N more` note counts requests, not rows), and counts the static assets that loaded (stylesheets, scripts, fonts, images, media, by CDP resource type) on one line, e.g. `+ 97 assets (css, js, fonts, images)`; the rows, the `... and N more` note and the assets line add up to N (nothing is shown when there were none; `-q` keeps the list, it is a result, not a hint). JSON keeps every request with its `resourceType` and lists up to 50 (pages, API calls and failures kept before assets when there are more). `dom submit`'s `Network Requests` (`data.networkRequests`) is the number of these reportable requests (listed plus `moreTriggeredRequests`; `data:`/`blob:` URLs and preflights not counted), the same total as the list title; it used to come from a separate counter in `data.triggeredRequests` (`[]` when none, absent when network telemetry is off) and how many more there were in `data.moreTriggeredRequests` (those are only in `bdg network list`). With `--no-wait` only requests bdg saw start before the command returned are listed (often none yet: use `bdg network list` afterwards). `bdg page navigate`/`reload`/`back`/`forward` do not list requests (they are the page load: use `bdg network list`). Attribution is by time, not cause: a request a page timer or poller starts during the action is listed too (and a poller keeps the network busy, so the action waits the full 2 s).

```text
✓ Element Clicked

Selector:      #save
Element:       button#save.primary "Save"
Method:        mouse events

Requests during the action (5):
  POST 127.0.0.1:8080/api/save → 200 (85ms)
  GET 127.0.0.1:8080/api/items → pending
  + 3 assets (css, images)
```

```json
"triggeredRequests": [
  { "requestId": "1234.5", "method": "POST", "url": "http://127.0.0.1:8080/api/save", "resourceType": "Fetch", "status": 200, "durationMs": 85 },
  { "requestId": "1234.6", "method": "GET", "url": "http://127.0.0.1:8080/api/items", "resourceType": "XHR", "pending": true }
]
```

A download an action starts (a click on an attachment link, a `download` link, a form that answers with a file) is reported after the requests, one line each: `Download: report.txt → /Users/me/.bdg/downloads/report.txt (completed, 15 B)` (`downloads: [{ url, suggestedFilename, path, state, bytes }]` in JSON, absent when none began). In a Chrome bdg launched (headless or not) downloads are saved into `downloads/` of the session directory (created `0700`), never your `~/Downloads`, under the name the page suggested, with ` (1)`, ` (2)`… before the extension when that name is taken, so earlier files are kept. `state` is `completed`, `canceled` (no `path`), or `inProgress` when it was still running as the action returned (no extra waiting: `bytes` is what arrived so far, `… so far` in text); the file appears at the reported `path` once it completes (until then Chrome writes it under its download id in the same directory). Downloads of tabs the page opens (`target="_blank"` links, `window.open()`) are named, reported and listed the same way (bdg receives download events on a browser-level connection). Chrome keeps a download behavior only while the connection that set it is open: if that browser-level connection drops while Chrome still runs, bdg sets it again on the page's connection (logged in `daemon.log`; downloads of new tabs are then still saved in `downloads/`, but under Chrome's download id as the file name (not renamed) and not reported), and if Chrome refuses the behavior, `bdg status` warns `Downloads: ⚠ downloads are not redirected to the session directory (…)` and reports stop naming session-directory paths. When the downloads directory cannot be created (e.g. a file named `downloads` is in its place), the session still starts but refuses downloads rather than letting Chrome save them to `~/Downloads`: each is reported `canceled` with a `reason` (`Download: report.txt (canceled, 0 B: bdg's downloads directory could not be created (…), so downloads are refused)`). Downloads that begin after the action returned are not in its result: `bdg status` (`Downloads: 2 (last: report.txt → …, completed)`, JSON `activity.downloads`) and `bdg peek` (same line, JSON `data.downloads`) list every download of the session. With `--chrome-ws-url` the browser is yours, so it is the exception: downloads go where that Chrome saves them (its download folder, usually `~/Downloads`), not to the session directory. bdg sets the download behavior `default` with events enabled on the page's connection only, so `path` is set only when Chrome reports where it saved the file, and downloads of tabs or popups the page opens are not tracked (no browser-level connection: it would count your other tabs' downloads as the session's, and a Chrome that allows one connection would ask again). Setting `default` replaces a download behavior another CDP client (e.g. Puppeteer or Playwright) set on that browser; Chrome drops bdg's when the session's connection closes. Downloads stay after `bdg stop` and `bdg cleanup` (which says `Downloads kept: N files in <dir>`, JSON `downloadsKept`); `bdg cleanup --purge` deletes a named session's directory, downloads included.

`click` and `hover` scroll the element into view first; when that moved the page, a `Scrolled` row says how far (`page down 1240px to reach it`, JSON `scrolledBy: { x, y }`).

`Element` (`data.element` in JSON) names the element the action hit, by its tag, id, classes and text (a shadow button's slotted label: `button.root "Ok, got it"`; its `aria-labelledby` or aria-label instead when it has one, as a screen reader names it), or for an element without text its aria-label, label (`input#user "User"`, `aria-labelledby` too), placeholder, title or image alt (`a#logo "Company logo"`), with its `name` attribute when it has no id (`input[name=email]`). A field with a label, or an id or a name no other element of its page (or shadow root) has, is named by it alone (`input[name=nl-email] "Newsletter email"`); otherwise by its position among same-looking siblings (`div.figure (2nd of 3)`), or the text of a nearby ancestor, in parentheses as context rather than a name (`input.toggle in div.view ("Write report")`; an element with a name of its own (aria-label, label, placeholder, title or image alt) keeps it quoted: `button.menu in div.hdr "Open menu"`), so a click by index or on one of several matches says which one it was. A numeric index refers to the last `dom query`, `dom form` or `dom a11y query` results (one cache holds the last of them), and the output says which: `Element: h3 "Welcome" (index 0 of the last dom query "h3")` (`data.indexSource: { index, command, query? }`; for an a11y query the `Selector` row above `Element` is left out, as its pattern is not a selector; instead a `Selector:` row follows `Element:` with the computed selector, e.g. `Selector:      html > body > button:nth-of-type(2)`, unless none was computed (the element is in an iframe, or in a shadow root whose path other elements share) or it is a bare `#id`, which the `button#id` descriptor shows; a path from an ancestor's id is shown). In JSON, `data.selector` of an action on an a11y index is a real selector that finds that element again with `dom query` (`#id`, or a path from the nearest ancestor with an id), never the pattern; when no selector finds only that element (it is in an iframe, or in a shadow root whose path other elements share), `selector` is left out. A script that threw names the index in its suggestion: `bdg dom get 0`. Errors name it too: a stale index says `The element at index 0 of the last dom a11y query "name:Accept all" is no longer in the page` and how to refresh it (87), and `fill`/`submit` on an element of a query or a11y query they cannot act on add `index 0 refers to the last dom query results ("h3": h3 "Welcome"); run bdg dom form to target form fields by index`. The status line has a check mark only for a clean success: an action with warnings (covered element clicked with DOM events, click not received, value mismatch, several matches) prints `⚠ Element Clicked (with warnings)` with the warning right below it, before the details and requests.

Actions also say what changed on the page, after the details and before the requests. A navigation is shown as `Page: navigated to https://…/secure (200)` (a new document, also at the same URL, as after a form POST that redirects back) or `Page: URL changed to …/#/active (same document)` (history API, hash), `navigation: { url, sameDocument, status }` in JSON; it comes from CDP events, so it is reported even when the page could not be read. Messages that appeared or changed in alert/status/`aria-live` elements, `<output>` or elements whose class or id has a word like flash, alert, error, toast, notice, message, invalid or feedback are listed as `New text: "Your password is invalid!" (div#flash.flash.error)` (`messages: [{ text, element }]`, at most 3 (then `(+N more)`, JSON `moreMessages`), 120 characters each, without close controls such as the "×" or aria-hidden parts; after a navigation the messages of the new page count; one found only by a class or id word counts when it is in the first viewport (measured after the navigation's scroll, so a `#fragment` target counts as in view), and headings (`h1`–`h6`) and `aria-labelledby` targets are never messages by a word alone, so a static footer's `h2#feedback` is not reported; alert/status/`aria-live`/`<output>` elements count wherever they are). Texts of only digits and time units (clocks, counters) are left out; other text that changes on its own (a rotating banner) can show up. Both are left out when nothing changed. A `click` or `submit` that changed nothing at all (no DOM change, request, navigation, dialog, new window or console message, checked again 300 ms later) prints `⚠ Element Clicked (nothing observed within about half a second: no DOM change, requests or navigation; later results are not watched: look with bdg dom query, bdg peek or bdg dom screenshot)` and has `effect: "none"`, still exiting 0; `effect: "none"` means nothing was observed in that time (the first read and a second look 300 ms later), not that the action did nothing. A form control whose value, checked state or selected option changed (no DOM change needed, also in a same-origin frame) and a change inside a same-origin frame count as changes when they are there at the first read, about 100 ms after the action; a handler that writes a property later, and a property the page's own timer writes in that time (a clock input), can't be told apart from the action, so the first is missed and the second makes the click a plain ✓ (measured: about 1 in 8 no-op clicks next to a clock input or a select or radio button the page changes every second; every one next to a range input it changes every 100 ms); a same-origin frame updating itself is left out as the page is; cross-origin frames are not seen. A form that fired `submit` during the action is never "nothing observed": the result says `Form submitted (cancelled by the page): form#login` when the page cancelled the submit and handled it in script (`submitted: { form, cancelled: true }` in JSON; a submit that changed nothing else used to read `effect: "none"`), or `Form submitted: form#login` when it went ahead without loading a new page (a submit that loaded one is the `Page:` navigation). A click whose handler prevents the submit (no `submit` event) keeps "nothing observed". `press-key Enter` in an input of a form that fired no submit and changed nothing else gets the same `⚠ Key Pressed (nothing observed within about half a second …)` and `effect: "none"` (exit 0); other keys never claim it. When the pressed button itself changed, its new state is reported: `Button changed: disabled, "Sending…"` (`controlChange: { element, disabled, text }`, only the parts that changed; its label, never a field's value, cut to 120 characters). A key press that clicked the element it was pressed on (Enter or Space on a button) says `Activated: button#plain (the key clicked it)` (`activated` in JSON). A press that flipped `aria-expanded` on the element it hit (or on the control a label stands for, or on the closest ancestor that has it) between `true` and `false` says `Expanded: true` or `Expanded: false` (`expanded` in JSON), so a menu button opening is no longer a bare `✓`. A `dom fill` whose `input` handler moved focus off the field says `Focus moved to: input#other "Other"` (`focusMoved` in JSON, labelled as the `Element:` row is; not when focus ends on the body). When nothing above is reported and the action added plus removed at least 3 elements (top-level nodes, counted without a cap; a replaced row counts twice, once removed and once added) and triggered no request, dialog, new window or console error, it says `DOM changed (200 nodes)` (`domChanges` in JSON), e.g. a hover that unmounted a list; not on a page whose DOM keeps changing on its own (several bursts of changes), and never for text, attribute or style changes alone. A mouse click that reached its element but whose release landed on another element that existed before (the clicked one unmounted on press and a sibling slid under the mouse) prints `⚠ The mouse was released on button#next, not on the clicked element: …` (`releasedOn` in JSON; the unmount itself is not reported, nor a replacement the page rendered). All these JSON fields are additive and absent when nothing was found. It is not claimed with `--no-wait`, for `hover` and `--right`, after a copy or cut, when the click hit a form control, label, media, iframe, popover button, a mailto:/tel:/javascript: or other non-http link, a link to another window or a custom element with a closed shadow root, or when focus moved to an element that is not a button or link; focus/hover class changes on the clicked element don't count as changes, shadow roots attached meanwhile do. Effects outside the DOM (CSS `:hover`/`:focus-within` styles, canvas) are not seen. This costs one page script sent before the action (without waiting for it) and one read after it (about 1 ms on small pages, under 10 ms on large ones); when the page does not answer (a pending navigation), bdg waits at most 200 ms for the snapshot and 250 ms per read.

A `click` (also `--double`) on a submit button whose form fails the browser's constraint validation (a required field left empty, an email without `@`) says which fields blocked the submit, as `dom submit` names them (a secret field, one `dom query` masks, by its validity state, `pw: tooShort: at least 8 characters`, `valueMissing`, `patternMismatch`, `tooLong: at most N characters`…, never by the browser's text, which says how many characters it has): the status line is `⚠ Element Clicked (submit blocked)`, followed by `⚠ Submit blocked: email: Please include an '@' in the email address. 'ada' is missing an '@'.` (fields by name, id or tag, separated by `; `), and JSON has `submitBlocked: [{ field, message }]` with the browser's validation message; the exit code stays 0. The first 5 fields are listed, then `; and N more` (JSON `moreSubmitBlocked`); names and messages are put on one line (control characters and line breaks become spaces) and cut to 200 characters, also in `dom submit`'s `Form has invalid fields` error. This replaces the "nothing observed" status line for such a click (JSON keeps `effect: "none"` when it applies). It applies when the clicked element (or the `<button>` holding it) submits a form: a `<button>` of type submit, also without a type, or an `<input>` of type `submit` or `image`, in its form or tied to it with the `form` attribute, also in an open or closed shadow root; the form has no `novalidate` and the button no `formnovalidate`; the click reached the button and the page did not cancel it; the form fired no `submit` event and still has invalid fields; and the click neither navigated nor triggered a request other than assets (images, fonts, stylesheets, scripts and media fetched with GET). A click that submits (whatever the page does with its fields afterwards), a `type=button` or `reset` button and a `--right` click or hover are reported as before. This costs one page script after the click (skipped after a navigation; at most 250 ms when the page does not answer). Form members are read through the browser's prototypes, so a field named like one (`<input name="elements">`, `name="addEventListener"`) changes nothing; a page that broke those built-ins gets the click reported as before. When the click is not read (a navigation, a timeout), the next click or key press removes what it left in the page.

```text
⚠ Element Clicked (submit blocked)
⚠ Submit blocked: email: Please include an '@' in the email address. 'ada' is missing an '@'.

Selector:      button:has-text("Go")
Element:       button "Go"
Method:        mouse events
```

`press-key` with `Enter`, or `Space` on a submit button, says the same when the submit the key starts is blocked: `⚠ Key Pressed (submit blocked)`, `⚠ Submit blocked: city: Please fill in this field.` and JSON `submitBlocked` (exit 0). Enter and Space on a submit button click it (Space on keyup). Enter in a field submits the way Chrome submits implicitly: in an `<input>` (also in a shadow root, or tied to its form with the `form` attribute) it clicks the form's first submit button in tree order, an `<input type=image>` too (nothing happens when that one is disabled), and in a form without a submit button it submits only from a text field (`text`, `search`, `url`, `tel`, `email`, `password`, `number`) that is the form's only one. The same conditions as for a click apply: no `novalidate` or `formnovalidate`, the page did not cancel the click (or the Enter `keypress`, without a button), no `submit` event, and no navigation or request that may carry the form (a page, API call or non-GET request; images, fonts and other assets the page loads meanwhile don't count, for `click` too). When the key starts a submit (the cases above: a submit button, a form with one, or a form's only text field), a submit the page's own key handler blocks is reported too: fields that fire `invalid` during the key press (e.g. a handler calling `requestSubmit()` on an invalid form, or a site's own validation) and are still invalid afterwards are listed when no form fired `submit`, each field once. Validity checks the page runs before the key press (on input or blur), or on a key that starts no submit (Space in a field, Enter in a form with several text fields and no button), are left out; one the page runs on keydown in a form Enter submits is listed like a blocked submit. Enter in a `<textarea>` adds a line, so it starts no submit by itself; but when the page cancels the Enter `keydown` (`preventDefault()`, as sites do to submit with `requestSubmit()`) and the form is left invalid with no `submit` event, the fields that fired `invalid` are reported as above (a `reportValidity()` on input after a line was added is not; a keydown handler that cancels Enter and only calls `form.reportValidity()`, with no submit attempt, is listed like a blocked submit). Unchanged: a key press that submits, Enter in a `<textarea>` that adds a line, in a form with several text fields and no submit button, on an element outside a form or on the page (`body`), Space anywhere but on a submit button, other keys, and Enter with Ctrl, Alt or Meta (no implicit submission). With `--times`, the presses are reported together: blocked when none of them submitted the form.

```text
⚠ Key Pressed (submit blocked)
⚠ Submit blocked: city: Please fill in this field.

Key:           Enter
Selector:      input[name=city]
Element:       input[name=city]
```

```text
✓ Form Submitted

Selector:           #login
Element:            button.radius "Login"
Submit Button:      used
Network Requests:   11
Wait Time:          1390ms
Page:               navigated to https://the-internet.herokuapp.com/login (200)
New text:           "Your password is invalid!" (div#flash.flash.error)
```

A region the page kept changing on its own right before the action (a status ticker, a polled cart badge, a list re-rendered on a timer) is not reported as the action's doing: its new text is listed under `Also changing:` instead of `New text:`, and an element of it whose children changed is named there too, e.g. `Also changing: aside#ticker "tick 51" (changing before the action)` or `Also changing: ul#list (changing before the action)` (`alsoChanging: [{ element, text? }]` in JSON, at most 3, `(+N more)` and `moreAlsoChanging` for the rest), and its changes do not make the action `(page still changing)`. What counts is the page's own churn: the nodes it kept putting in place of others (a ticker's replaced text or `<span>`). A message, or the box around a ticker, is listed under `Also changing:` only while its text besides those parts stays the same; when anything else in it changed (the action's "Order placed" or "Saved!" next to the ticker, also when the ticker replaces its own `<span>` in the box), it is `New text:` with the ticker's part included, the action's changes in it count for `(page still changing)` as usual, and it gets no `Also changing:` row; and a message the action renders into a container the page keeps re-rendering (a validation error in an app root) stays `New text:`. `Shown:` is not affected. bdg keeps one MutationObserver on the page between actions for this (the only thing it leaves running there, under 1 µs per changed node), noting when the page changed which element while no action ran; an element counts when the page changed it in at least 3 separate updates within the 8 s before the action, the last within 3 s (the page's own clock, up to the moment the action's watch starts). The text is reported either way, so a result that lands in such a region (a cart badge the page also polls) still shows, under `Also changing:`. Known limits:

- The first action after `bdg attach`, `--chrome-ws-url` or `bdg page switch` sees only what the page changed since bdg connected to it (each new document is watched from its start).
- A region that starts updating on its own only during the action (no updates before it) is reported as today: its text as `New text:`, its changes as `(page still changing)`.
- A region the page changed 3 times or more within the 3 s before the action and that the action then fills (the tail of an earlier action's chunks, a list rendered in pieces at load) is treated as changing before the action: its text is under `Also changing:`, and the action may return before its last piece. Example: a Load more that appends in chunks and updates `div#s` "Showing N of 90"; the first click says `New text: "Showing 10 of 90"`, its later chunks land after it returned, and a second click 1 s later says `Also changing: div#s "Showing 40 of 90" (changing before the action)` with no `New text:` (in `--json` the text is in `alsoChanging`, not `messages`). The result stays visible with its text; to be sure it is complete, wait for it (`bdg dom wait <selector>`) or read the element again (`bdg dom get <selector>`).
- Regions inside shadow roots are not watched between actions; they are reported as without this.

`click`, `hover` and `press-key` also list the elements they showed, after `New text`, so plain text a handler adds next to the button (a red `<span>` with no role or class) is reported too: `Shown: div.figcaption "name: user2 View profile"` (`shown: [{ text, element }]` in JSON, at most 3, outermost first, 120 characters each; texts already listed as new messages are left out; more than 3 print `(+N more)` as the last row, `moreShown` in JSON, counted past the 10 the page returns; `(+N or more)` and `moreShownPartial` when its 10 ms scan stopped early; `moreShownPartial` is also set when the scan stopped before finding any more than the listed rows or none at all, and the last row then reads `(scan cut short: more may be there)`; also when the page did not run the scan). These are elements with visible text added near the target, such as the item Enter added to a to-do list (`Shown: li "Buy milk"`), and popups and messages added anywhere, such as a tooltip appended to the body (for a `click` or `press-key`, only elements with a `dialog`, `alertdialog`, `alert` or `status` role count outside the target's container, so a toast, ticker or `aria-live` region updating elsewhere is not attributed to the press). Text in textareas, selects, password inputs, elements whose `autocomplete` ends in `password` or `one-time-code` and elements named like secrets is left out; field values are never read. Near means inside the target's form, search box (`<search>` or `role="search"`), dialog or combobox, or, without one, inside its grandparent (its parent when the grandparent is the body), looking through open shadow roots (a dialog a custom element renders in its shadow root counts); popups and messages are elements with a tooltip, menu, listbox, dialog, alert or status role, `popover`, `aria-live`, or a message-like class or id (flash, alert, error, toast, …). A widget elsewhere on the page that changes meanwhile (a ticker, a chat badge) is left out, and an element re-rendered with the text it had before does not count. A `click` on an element with `aria-expanded` also reports the elements it un-hid among those its `aria-controls` names and its next sibling element (`Shown: ul "Pricing Careers"` after opening a menu by setting `hidden = false`), with no DOM change needed. A dialog with no text is listed by its name: its `aria-label`, else the `aria-label`, placeholder or title of the first element in it that is not a secret's (`Shown: dialog "Search"`), in the light DOM and in shadow roots alike. A `click` or `press-key` that opens a `<dialog>` already in the page (`showModal()`, the `open` attribute or `command="show-modal"`, in the light DOM or an open shadow root, anywhere on the page) lists it the same way, e.g. `Shown: dialog#search "Search docs"`, when the `open` attribute appears while the press event is dispatched (a handler, also after `await Promise.resolve()` or in a microtask or React effect); a page that opens a dialog on any first click (a consent or newsletter prompt) is reported because the click did open it. Dialog limits: a dialog opened after the click's task (after `await` of a fetch or import, or in a timer) is not reported, which keeps dialogs the page opens by itself on a timer out of the result; one the click opens in the next animation frame is usually reported, and a dialog the page's own animation loop opens in the frame right after a click may be reported as the click's effect (narrow); a dialog the page closed earlier in the same watch and the click reopened is not reported; a popover (`popovertarget`) or a `<details>` the click opened is not reported either. Known limits: a widget re-rendering near the target (light DOM or shadow root, such as a clock) can appear under `Shown:`, and so can any node the page adds by itself during an action (an earlier action's timers still running, a ticker or `role=status` region, a feed or chat bot), also in its `(+N more)` count, so check with `bdg dom query` or a second action; an element a plain click un-hides without `aria-expanded` is not listed; results arriving after the watch window are not. For a hover, bdg also notes which elements were hidden right before the mouse moved, among the target's parent and everything in it and the tooltips, menus, listboxes, dialogs and popovers anywhere (up to 1500 elements, within 8 ms), and reports those shown afterwards, so a caption that only a CSS `:hover` rule shows counts too; elements are kept by identity, so content moving in the page does not pass for revealed. A hover never claims "nothing observed" (it often only styles), and a key press only for Enter in an input of a form that submitted nothing and changed nothing else (a key press often only changes a field's value).

```text
✓ Element Hovered

Selector:      .figure
Element:       div.figure (2nd of 3)
Method:        mouse events
Shown:         div.figcaption "name: user2 View profile"
```

`click`, `fill`, `press-key`, `submit`, `hover` and `scroll` also list the console errors and uncaught exceptions they caused, after `Shown`: a handler's throw, a throw in a timer or promise it started (`Uncaught (in promise) …` for an unhandled rejection), `console.error` and failed `console.assert`, browser errors such as failed loads, from the page, its iframes and workers, and after a navigation the errors of the new page. `Errors: Uncaught Error: handler exploded (app.js:3:142)`, `[2x]` before a repeated one, and `+N more (bdg console --level error)` when there were more than 3 distinct ones (`errors: [{ text, source, count }]` and `moreErrors` in JSON; `source` is `url:line:column`, 1-based, or a failed load's URL; texts on one line, 120 characters each; absent when there were none). Repeats are grouped like `bdg console` groups them (same text and source); in human output, errors whose text and shortened source are the same (`/a/event?x=1` and `/b/event?y=2` both shorten to `event`) share one row, their counts added, as `[2x] … (event, 2 sources)` (JSON keeps one entry per source). Errors whose first stack frame is a script on a host the default tracking filter drops (Google Tag Manager, Optimizely and the other `--capture-all` hosts), unless that host is the page's own site (same last two host labels), are left out and counted (stackless entries such as a tracker's `Failed to load resource` are still listed): `(+2 from filtered trackers)` after the page's own errors, or, when trackers were the only ones, `Errors: none from the page (2 from filtered trackers hidden; bdg console --level error)`; `hiddenTrackerErrors` in JSON (human output only changes); a session started with `--capture-all` lists them. `network list` says when that filter left requests out at capture (`3 tracking requests excluded at capture (start the session with --capture-all to keep them)`; `trackersExcluded` in JSON). An error counts when bdg received it from the start of the action until its result was read (by arrival, not by Chrome's timestamps, so a remote Chrome whose clock differs makes no difference), so one a page timer or poller logs meanwhile is listed too, and one the page logs after the action returned is not (`bdg console` has it). Errors logged before the action and warnings are left out. A failed action (target not found, not fillable, refused with `--strict`) has no `errors`: it fails before the page's handlers run, and a handler that throws does not make the action fail (the action succeeds and lists the error). They are read from the session's console telemetry (none when it is off), without waiting.

```text
✓ Element Clicked

Selector:      #save
Element:       button#save "Save"
Method:        mouse events
Errors:        Uncaught TypeError: Cannot read properties of undefined (reading 'id') (app.js:41:17)
               [2x] Save failed (app.js:52:13)
```

`click` (also `--double`/`--right`) and `press-key` say when the page was still changing as they returned, so an agent waits for the result instead of reading a half-rendered page: the status line ends `(page still changing)` and a note below it says what was pending, e.g. `⚠ The page was still changing when the click returned (page busy running a script); wait for the result with bdg dom wait <selector>`. JSON has `settled: false` and `pending` with what was seen (absent when the page looked settled; the exit code stays 0):

- `requests`: document, fetch/XHR and script requests the action started that were still running (images, stylesheets, fonts and streams do not count)
- `navigation`: a new page was still loading
- `loading`: a loading indicator that appeared during the action and was still shown (`aria-busy="true"`, `role="progressbar"`, or a class or id word `loading`, `loader` or `spinner`), e.g. `"div#loading"`
- `domChanging` (changes inside a region the page kept changing right before the action, `Also changing:`, do not count): elements kept being added, removed or changed in bursts: at least 2 within 500 ms with the last one under 150 ms of quiet time ago (or a single one more than 150 ms old, when the page could not run for most of the time since: at most 75 ms of quiet time; this only costs the 250 ms second look, since `domChanging` still needs a fresh change at it), then a second look 250 ms later sees at least one more, with no quiet gap over 150 ms up to that look (text-only changes such as clocks and style animations do not count). Time during which the page's main thread could not run its tasks is not quiet time: while the action is watched, a timer in bdg's own world (not visible to the page, except in the main-world fallback for frame-scoped connections) notes when it runs over 10 ms late, as during a long task or when a starved renderer runs the page's timers late, and that time is left out of each gap. So a page whose changes come 250 ms apart around a 200 ms long task, or whose 50 ms steps come 200 ms apart because its timers run late, is still changing. A render that ends more than 150 ms of quiet time before the second look is settled; one whose last commit comes within 150 ms of it is reported changing. Changes more than about 150 ms apart while the page could run are reported as settled: the first look comes about 150 ms after the action and sees only one of them
- `busy`: the page did not answer within 250 ms, as when a long script runs right after the action (saucedemo's `performance_glitch_user` login). bdg then asks whether the page ran a long task (over 50 ms) since the action began; a page that answers within 250 ms more without one only ran its tasks late (a starved renderer on a loaded machine) and its answer is waited for instead of calling it busy. A renderer descheduled in the middle of a task can still record a long task, and is then reported busy. bdg asks at most once per action, so this adds at most 250 ms to an action: a page running an endless script is reported busy about 500 ms after the action (450 ms when the script was already running before it)

```text
⚠ Element Clicked (page still changing)
⚠ The page was still changing when the click returned (page busy running a script); wait for the result with bdg dom wait <selector>

Selector:      #login-button
Element:       input#login-button.submit-button.btn_action "Login"
Method:        mouse events
Page:          URL changed to https://www.saucedemo.com/inventory.html (same document)
```

This adds nothing to an action's time except when the DOM looked busy (250 ms plus one read). Not checked with `--no-wait` or for `hover`, `fill`, `scroll` and `submit` (`submit` has its own waits). Work the page starts later on its own (a poller, an animation) is not attributed to the action; a request a poller started during it can be counted. A result that a timer renders later with nothing before it (no DOM change, request or loading indicator, such as `setTimeout(render, 2000)`) is not detected, and such a click is reported as `nothing observed within about half a second` (later results are not watched): look with `bdg dom query`, `bdg peek` or `bdg dom screenshot`, or wait for the expected element with `bdg dom wait`. bdg does not wrap the page's timer functions to find out.

The fallback also works for elements without a `click()` method (SVG, MathML): it dispatches a `click` MouseEvent (bubbling, cancelable, composed) the page's listeners see. If the fallback script itself throws, the action exits 91 (the page's own code threw) and names the exception; only an element that really left the page is reported as removed (83, or 87 for an index).

`click` and `hover` fall back to DOM events when a real mouse cannot reach the element (covered, hidden, zero-size, `pointer-events: none`) and warn. With `--strict` they refuse instead and exit 90 (`RESOURCE_CONFLICT`: the element exists, but the page's state blocks the request), dispatching nothing, so the page is unchanged; the message names what covers the element, in the words `dom layout` uses (`covered by div#modal`, or `under transparent div#cover (clicks land on it)` when the cover paints nothing there), and suggests `bdg dom layout`:

```text
Error: Did not click button#covered "Covered": it is under transparent div#cover (clicks land on it), so a user could not click it (--strict)
See what is in the way with bdg dom layout '#covered', then close the overlay or scroll; without --strict bdg uses DOM events instead
```

`--strict` also fails a click whose mouse press was sent but did not reach the element (the "click may not have reached the element" warning otherwise), saying where it landed when the page saw it: `Did not click button#save "Save": the press did not reach the element (it was sent, but landed on div#overlay) (--strict)`, or `(it was sent, but the page saw no press: the browser may be showing a dialog or bubble that captures input)`. The press is released, and `--double` presses no more. Without `--strict` the warning says the same and names the next step (`The click may not have reached the element: the press landed on div#overlay; see what is in the way with bdg dom layout 6`; exit code stays 0). Likewise a click whose element the page removed or replaced while the mouse was pressed (a re-render on `pointerdown`), so that it got no `click`, warns (`the page replaced it while the mouse was pressed, so it got no click`) and under `--strict` exits 90; an element that re-renders itself after its `click` counts as clicked, and so does a click that navigates or opens a tab. A right click is not checked for this, since it sends no `click`. The check sees presses inside closed shadow roots too, so a click on an element there that reached it does not warn.

After `dom fill` the field's value is read back. When the page did not keep the value given (it rejected or moved the input, e.g. a handler that writes it into another field; for text-like fields judged by the same rule as the late read below, #901) the fill fails with exit 90 (`RESOURCE_CONFLICT`; exit 0 with a warning before #867), `The field's value is "" after filling (expected "Lovelace"); the page may have rejected or moved the input`, with a suggestion (check the format the field accepts with `bdg dom get`), and the `--json` error envelope (`success: false`, `exitCode: 90`) has `valueMismatch: { "expected": "Lovelace", "actual": "" }` at top level, next to the fill's other fields (`selector`, `element`, `value`, `triggeredRequests`…); the fill's other warnings stay in `warnings`. When another text field of the form changed to the value given during the fill (values of at least 2 characters), the error ends `the value appeared in input#first-name instead` (`movedTo`). The error names the field: `Fill '#hours' (input#hours "Hours"): the field's value is "24.00" after filling (expected "8"); …` (an index is named with its list); the values are JSON-quoted (line breaks and quotes escaped) and cut to 200 characters with their full length, `"xxx…" (100000 characters)`, in the message only: `valueMismatch` in `--json` keeps them whole, as `value` does (`dom fill` has no `--full`). Values are compared as the browser normalises them (colors case-insensitively, numbers and ranges as numbers, email trimmed, textarea line endings, times without zero seconds). A plain number given to a text-like field (`8`, `-5.2`, `.5`, `8.00`; text, search, tel, url, password, textarea) matches the number the field shows formatted: one currency (`$`, `€`, `£`, `¥`, `zł`, any Unicode currency sign, or a three-letter ISO code such as `PLN`, `USD`; any three uppercase letters count, `8 ABC` too) before or after it, `%` after it, a sign (`-`, `+`, the Unicode minus `−`) or accounting parentheses (`($5.00)` and `$(5.00)` are `-5`), whitespace (NBSP too) and thousands separators in the `1,234.5` and `1 234.5` forms (space, NBSP or narrow NBSP; dot decimal) are ignored, so `8` filled as `$8.00`, `8 PLN` and `5.2` as `5.20%` succeed, while `8` raised to `24.00` fails; locale forms (`8,00`, `1.234,5`, `1 234,50`) are no number match. Since #901 a value that is no number match is judged by the formatting rule below, so it passes with `Page shows:` when it keeps the input: locale forms, a value that is not a plain decimal given as text (`$8` shown as `$8.00`, `1,234` as `1234`), a page that rounds what it shows (`0.30000000000000004` as `0.3`), a trailing minus (`5.00-`), fullwidth digits, `1'234.50`, Indian grouping (`1,23,456.00`) and lowercase codes (`8 pln`); one that keeps little of it (`1e3` shown as `1000`) fails with exit 90. Integers beyond 2^53 are compared as floating-point numbers. Deliberate mismatches: a value the page cut to the field's maxlength is reported as `The value was cut to 10 characters by maxlength` (`truncatedTo`), and a mismatch of a secret field (the fields `dom query` masks: passwords, one-time codes, card data, CSS-masked fields…) without its value or length (`The page kept another value than the one filled (secret field, value not shown)`, values masked as `••••` plus `masked: true`; passwords used to give `expectedLength`/`actualLength`). The value is read back separately, a moment after the fill returned and for at most 1 s; when the change navigated the page (a `<select onchange="form.submit()">`) the fill reports success without it. A value read back as given is read again 2 s after the fill (#892), while bdg waits for the network, so a default fill takes about 2 s: when the page has put the value back by then (a timer or a controlled input that rejects the value, a checkbox unchecked, a select reset, a field remounted with its old value; a remounted field is found again by the selector and index) the fill fails with exit 90 and the same `valueMismatch` as above. For a text field only its old value (from before the fill; compared trimmed, inner whitespace collapsed and case-folded, and only when its letters and digits differ from the value given, so re-filling `5551234567` into a field showing `(555) 123-4567` passes, and only when the whole old value is not the page's format of the value given, #930: the same amount, `8,00` or `1 234,50` for a plain decimal, rounded only to the decimals it shows, `1,000` never `1`; the same phone number after its country code, `+33 6 12 34 56 78` for `0612345678`; an ISO date written out as exactly its day, year and a month name of the page's `lang` or `navigator.languages`, `10 November 2026` for `2026-11-10`; so re-filling a value an earlier fill left formatted passes with `Page shows`, while an old value with any other word or digit group, `Jane Smith` after `Jane` or `0.00` after `8.00`, stays a revert. Known limits: a value given without a country code accepts any, `+1 612 345 678` for `612345678`; other re-fills over a formatted value (autocomplete, address, a card mask, `8.00 h`, numeric or weekday dates) exit 90) or a blank (when the value given was not blank) counts as a revert. Any other later value counts as the page formatting the value and passes when it keeps the input: the runs of letters and of digits of the value given (accents dropped, `ł` as `l`, `ß` as `ss`, case-folded) that the later value still holds, separators ignored, make up more than half of its letters and digits (a digit run counts when the later value's digit groups, read together across separators, hold it as it is, `20240105` in `2024-01-05`, `0004` in `4111 1111 1111 0004`, or as whole groups without leading zeros, `05` as the `5` of `Jan 5, 2024` but never the `1` of `11`; an input of at most three letters and digits needs whole runs, a digit run as whole groups and a letter run as the start of a later word, so `war` → `Warsaw, Poland` and `pol` → `Poland` pass while `ok` → `Broken` and `3` → `13` do not; a single-digit group only starts or ends such a number, so digits written one by one, `id-2-0-2-4`, spell none; all the digits count when the later value has the same digits regrouped in groups of at least two, `20240105` as `05/01/2024`), or a plain decimal was rounded (`3.14159` → `3.14` in a text field), or the later value shows a run of mask characters (`•`, `*`, `●`: `4111111111111111` → `•••• •••• •••• 1111`), or the value given has no letters or digits, or either value is over 10,000 characters (not judged, so the read stays fast). So a phone mask applied after a debounce (`5551234567` → `(555) 123-4567`), a date written out (`2024-01-05` → `Jan 5, 2024`) or reordered (`05/01/2024`), a currency (`1234.5` → `$1,234.50`, `1234,50 zł`), `05` → `5`, upper-casing or trimming on blur, an autocomplete (`war` → `Warsaw, Poland`) and a normalised address (`1 main st` → `1 Main Street, Springfield, IL 62701`) pass. A later value that keeps little of the input is the page replacing it (#906): the fill fails with exit 90 and the same `valueMismatch`, the message saying `the page replaced the value within 2 s of filling: the field's value is "draft-a43d62" (expected "gift wrap, leave at door"); it did not keep the input` (a secret field: `the page replaced the value after filling with another one (secret field, value not shown)`), and the suggestion says the page did not accept the value, to report the rejection, and that forcing the value by script (`bdg eval`) or by removing the field's listeners bypasses the page, which will not use it. Before reporting that, bdg reads the field once more 500 ms later and judges what it holds then, so a suggestion still streaming in at 2 s (`Warsaw Ce`, then `Warsaw Central Station`) passes; a value still changing after that is judged as last seen. bdg waits those 500 ms itself, so a page whose timers do not run (fake timers, #940) gets the second read too; when it fails, gets no answer within 1 s, or finds no field (the page navigated away), the replaced verdict stands (exit 90). The output then keeps `Value: 5551234567` and adds `Page shows: (555) 123-4567` (`pageValue` in JSON, the latest read's; also when the read right after the fill finds the value formatted, `$8.00` for `8` or a postcode upper-cased on blur; never for a secret field); for a checkbox, radio, select, number, date, color or contenteditable field any later change is a revert. A field emptied later fails too; its suggestion adds that a page that clears the field after an automatic submit (a search box) may still have taken the value. Known limits of the late read: a revert more than 2 s after the fill is not seen; `--no-wait` skips it (the value is read only right after the fill); a later value that contains the whole input passes as formatting (`note` → `Enter a note`), and so can an input found whole in an id or a date by chance (`1` in `draft-2061c1`, `2024` in `draft-2024ab`, `07` in `2026-11-07`); a partial overlap passes when more than half of the input's letters and digits remain (`my address` → `Enter address`, `order 1234` → `order 9876`, `+48 600 100 200` → `+48 600 999 200`); a later value that formats without keeping the input's runs fails with exit 90: units (`1 hour` → `60 min`), a 24-hour time written in 12-hour form (`14:05` → `2:05 PM`), a number spelled out (`5` → `five`), abbreviation or truncation (`Acme Corporation Ltd` → `Acme`), a translation (`München` → `Munich`), a code mapped to its label (`pl` → `Poland`), a name variant (`alice` → `Alicia`), digits written in another script (Arabic-Indic `١٢٣٤٥` for `12345`); a number or range field keeps the stricter rule, so a number field the page rounds later (`3.14159` → `3.14` after 300 ms) fails with exit 90; a page busy or navigating at the late read makes the fill take up to about 3 s (the 2 s window plus the 1 s read timeout), then the fill stands (busy or navigating at the second read after a value judged replaced: up to about 4.5 s, then the exit 90 stands); action effects and requests are collected after the late read, so they cover those 2 s. With `--no-blur` the value is read before the field's blur handler reformats it. The read right after the fill judges a text-like field's value by the same rule as the late read (#901): a value the page formats while filling (`sw1a 1aa` upper-cased on blur to `SW1A 1AA`, a phone mask on `input`) passes with `Page shows:` and `pageValue` (exit 90 before #901, which changed #867's strict comparison); a return to the old value or a blank fails as before (`The field's value is "Berlin" after filling (expected "Paris")`), and a value that keeps little of the input fails with the replaced message above (`8` raised to `24.00`); the late read still runs after it, so a formatted value the page reverts later fails. That read keeps the strict comparison for a value cut to the field's maxlength (`truncatedTo`), for values over 10,000 characters, and for checkbox, radio, select, number and range fields. Known limit (both reads): re-filling a field that still shows the page's format of the same value counts as a return to the old value when the format changes its digits (`8` into a field showing `8,00`, `0612345678` into `+33 6 12 34 56 78`): exit 90; clear the field first.

Failed requests have `failed: true` and `errorText` (no `status`).

A file input takes local file paths (relative to the current directory) and uploads those files to the page: only pass files the task needs.

`dom fill` enters the text of a text field (`<textarea>`, and `text`, `search`, `url`, `tel`, `email` and `password` inputs) the way a user types it: it empties the field, then types the value with CDP `Input.insertText` (if a focus handler has put text back by then, that text is selected first, so the typed value replaces it; a restore arriving after the typing is reported by the read-back), so the page gets trusted `beforeinput` and `input` events (`insertText`), `change` when the field is blurred, and Chrome applies `minlength` as it does to typed text. A value shorter than the field's `minlength` is filled with a warning (`The value is shorter than the field's minlength (8); the form will not submit until it is fixed`), `dom form` lists the field as invalid, and a `dom click` on the submit button or `dom press-key Enter` reports `submitBlocked`. A value longer than `maxlength` is refused (exit 81, the field is left alone) rather than cut as typing would cut it, so a flow never goes on with a value other than the one given (for a secret field the refusal gives only the field's limit, `The value is longer than the field accepts (at most 4 characters)`, and a value the browser rejects is not quoted). When the page cancels `beforeinput` the value is set anyway, with a warning. The field must have the focus right before the text is typed; if the page moved it away, the value is set without typing, with a warning: `The value was set by script, not typed (the field lost the focus before bdg typed), so the browser does not apply minlength to it` (also when the field cannot take the focus, e.g. a hidden one, when typing failed, or when the typed text did not reach the field). If the page moves the focus while bdg types (a `beforeinput` handler that focuses another field), the text lands in the other field: `dom fill` then fails with exit 90 (`RESOURCE_CONFLICT`) and names that field, never the text: `Did not fill input#password "Password": the page moved the focus to input#search "Search" as bdg typed the text, so input#search "Search" got it instead`. Known limit: text that lands in a field of a cross-origin frame, or in an element that is not editable, cannot be seen by bdg; the value is then set the old way, with the warning `The value was set by script, not typed (the typed text did not reach the field), …`. Other fields (number, date, color, range, select, checkbox, contenteditable) get their value through the field's setter and events, as before.

`dom fill` shows the value of a secret field masked, as `dom query` does: `Value: ••••` (JSON `value: "••••"` and `sensitive: true`) for a password field, a field masked by CSS, `autocomplete` `cc-*`, `one-time-code`, `current-password` or `new-password`, or a field whose name, id or autocomplete is a secret field name (see [Secret field names](#secret-field-names), e.g. `api_key`, `token`, `client_secret`, `pass`), or a text-like field whose label text is one (`aria-label="Password"`, a label `Token`, a placeholder `API key`). Passwords used to show `********`. An emptied field shows `(empty)`. On a secret select, `Option not found` names neither the value nor the options, only how many there are (`2 options available`).

Interactions run one at a time per session (concurrent `press-key` calls no longer interleave). Values the browser would not take as given (a color that is not `#rrggbb`, a range value outside min/max or off-step, an unparseable number or date) fail with exit 81 and leave the field's previous value; a number outside min/max is filled with a warning.

```bash
# Fill inputs
bdg dom fill "#username" "admin"
bdg dom fill "input[type='password']" "secret" --no-blur
bdg dom fill "#search" "query" --index 1          # Second match (indices are 0-based)
bdg dom fill 0 "value"                            # Use cached query index (0-based)
bdg dom fill "#upload" "./a.png,./b.png"          # File input: one path, or several separated by commas
bdg dom fill "#upload" ""                         # Clear a file input

# Click elements
bdg dom click "#login-btn"
bdg dom click "button.submit" --index 2
bdg dom click 0                                   # Use cached query index (0-based)
bdg dom click "#fast-btn" --no-wait               # Skip network stability wait
bdg dom click "#start" && bdg dom wait "#finish" --visible   # Results shown later by a timer
bdg dom click ".row" --double                     # Double-click
bdg dom click ".row" --right                      # Right-click (context menu)
bdg dom hover "nav .menu"                         # Hover (opens hover menus; lists what it showed)
bdg dom hover --off                               # Move the mouse off the page (closes them again)
bdg dom click "#save" --strict                    # Exit 90 instead of DOM events when covered or unreachable
bdg dom fill "#tags" "a,c"                        # <select multiple>: several options
bdg dom click "#delete" --dialog dismiss          # Cancel the confirm() it opens (page sees false)
bdg dom click "#rename" --prompt-text "Ada"       # Answer its prompt() with "Ada"

# Navigate the session page
bdg page info                                     # URL and title of the session page
bdg page navigate https://example.com/next        # Load a URL and wait for it
bdg page back                                     # History back / forward
bdg page reload                                   # Exits 80 (Could not load <url>: net::…) when the reload ends on Chrome's error page
bdg page emulate --viewport 900x700               # Change the viewport mid-session (responsive checks)
bdg page emulate --color-scheme light             # ...or prefers-color-scheme; --reset clears both

# Tabs and windows the page opens (popups, target=_blank links)
bdg page tabs                                     # List them: * marks the session tab, (opened by N)
bdg page switch 1                                 # Act on tab 1 (0-based), or: bdg page switch authorize
bdg page close 2                                  # Close a tab (default: the session tab)

# Press keys (for Enter-to-submit, keyboard navigation)
bdg dom press-key ".new-todo" Enter                # TodoMVC pattern: submit with Enter
bdg dom press-key "#search" Enter                  # Search box submit
bdg dom press-key "input" Tab                      # Tab to next field
bdg dom press-key "input" ArrowDown --times 3     # Navigate autocomplete
bdg dom press-key "body" Escape                    # Close modal/dialog
bdg dom press-key "textarea" a --modifiers ctrl   # Select all (Ctrl+A; meta = Cmd+A works too)
bdg dom press-key "textarea" z --modifiers ctrl   # Undo (also C, X, V; ctrl+shift+z redoes)
bdg dom press-key 0 Enter                          # Use cached query index

# Submit forms (smart wait for navigation/network)
bdg dom submit "#login-form"
bdg dom submit "#login-form" --wait-network 2000  # Wait 2s for network idle
bdg dom submit "#login-form" --wait-navigation    # Wait for page navigation (any new document, also at the same URL)

# Scroll page (waits for lazy-loaded content)
bdg dom scroll "footer"                           # Scroll element into view
bdg dom scroll --down 500                         # Scroll down by pixels
bdg dom scroll --bottom                           # Scroll to page bottom
bdg dom scroll --top                              # Scroll to page top
bdg dom scroll "li.item" --index 5               # Scroll to nth match
```

An action (`click`, `hover`, `press-key`, `submit`, `fill`, `scroll`) whose navigation ends on Chrome's error page (connection refused, DNS, TLS, redirect loop, ...) exits 80 (#873; exit 0 with `✓` before), as `bdg <url>` and `page navigate` do: the status line is `⚠ Element Clicked (navigation failed: net::ERR_CONNECTION_REFUSED)` with `⚠ Could not load <url>: net::ERR_CONNECTION_REFUSED` below it and the rest of the output as before, and the `--json` error envelope (`success: false`, `exitCode: 80`) has `navigationFailed: { url, errorText }` next to the action's other fields (`selector`, `navigation`, `triggeredRequests`…) at top level. The action did happen, but the next command would run on the error page. A link or form whose server redirects to a scheme Chrome refuses (`myapp://callback`, `javascript:`, `view-source:`) fails the same way, the page staying where it was: `⚠ Could not load myapp://callback: net::ERR_ABORTED`, `navigationFailed.url` the refused URL (#890). Chrome's certificate warning is no failure. A load that fails after the action returned is not seen (`bdg dom wait --load` exits 80 then). A new page that answered but whose response has not ended is no failure either: exit 0 with `⚠ Element Clicked (page still changing)` and `(a new page still loading)`; `dom submit` says `The new page was still loading after <timeout>ms` as a warning at `--timeout` (exit 102 before). What decides it is whether the page's response had started by the deadline: a server that sent its status and headers but not the whole body is `⚠ still loading`, exit 0; a server that has sent nothing yet (it answers only after `--timeout`, or never) is still the timed-out error, exit 102 (`dom submit "#form" --timeout 1500` against a server that answers after 2.5 s exits 102). `dom submit` stops waiting as soon as Chrome's error page shows, so its result no longer depends on whether the network goes idle within `--timeout`.

`dom submit --json` reports `clicked` (a submit button was used), `networkRequests` and `elapsedMs` (milliseconds from the submit until it stopped waiting, the `Wait Time` row; the name `dom wait` uses) next to the action fields; a navigation is `navigation` (absent when the page did not navigate).

A command given while a navigation still waits for the server (a link click, a submit or a script went to a URL that has not answered; the action that started it said `⚠ Element Clicked (page still changing)` with `a new page still loading`) gets no answer from the page: Chrome holds the page's commands until the new document arrives. When that same navigation still waits 5 s after the command came, the command exits 102 (`CDP_TIMEOUT`) with `The page is not answering: it is still waiting for the server to respond to <url>` and the suggestion `Wait for the page to load, or load another one: bdg page navigate <url> (or end the session: bdg stop)` (`--json`: `success: false`, `exitCode: 102`, `suggestion`), in human mode too; before, it waited 30 s and exited 81 with a bare `Command timeout (30s)` (#946). A navigation that answers within the 5 s, or one a newer navigation replaced, lets the command run. The failed command is not recalled inside Chrome: it may still run once the page answers (as after the old 30 s timeout). `bdg page navigate <url>` and `bdg page reload` cancel the pending navigation first (`Page.stopLoading`) and then run as usual, also after held commands; `page reload` then reloads the last page that loaded. `bdg cdp` (and `dom query`, which is built on it) and `dom wait` (every form; bounded by its own `--timeout`, the way to wait for a page an action left loading) are not failed fast. Any command that runs into the daemon's 30 s command timeout exits 102 (81 before): a command subject to the hold names the pending navigation when there is one; `bdg cdp`, `dom wait`, `page navigate` and `page reload` say `Command timeout (30s)` with a suggestion (with Fetch interception on, the Fetch message of the CDP section).

A submit whose wait runs out (`--timeout`, exit 102) names what it was waiting on: its page request and how far it got (`timed out after 10000ms waiting for navigation: POST …/authenticate pending for 10s`, `… returned 503 Service Unavailable`, `… failed (net::ERR_…)`), or else the requests still running (`waiting on GET …/app.js (pending 9s) and 2 more`).

Scroll output reports the viewport without scrollbars (`Viewport: 1905×993`) and the page size of the scrolling element, the same numbers as `dom layout`. A page scroll that moved nothing says why, as a warning (still exit 0): `Nothing to scroll: the document is no taller than the viewport (993px)`, `Nothing scrolled: the page is already at the bottom`, or that scrolling may be locked; while the page is still loading it adds `The page is still loading (document.readyState: loading); wait for it with: bdg dom wait --load`.

**Press Key Options:**
| Option | Description |
|--------|-------------|
| `--index <n>` | Element index if selector matches multiple (0-based) |
| `--times <n>` | Press key multiple times (1-1000, default: 1) |
| `--modifiers <mods>` | Modifier keys: shift,ctrl,alt,meta (comma-separated) |
| `--no-wait` | Skip network stability check |

**Supported Keys:**
- Navigation: `Enter`, `Tab`, `Escape`, `Space`, `Backspace`, `Delete`
- Arrows: `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`
- Page: `Home`, `End`, `PageUp`, `PageDown`
- Letters: `a`-`z`
- Digits: `0`-`9`
- Function: `F1`-`F12`
- Modifier keys: `Shift`, `Control` (`Ctrl`), `Alt`, `Meta` (`Cmd`); the key holds its modifier down for its `keydown` (`shiftKey: true`)
- Numpad: `NumpadEnter` (`key` is `Enter`, `code` is `NumpadEnter`)
- Punctuation (US layout): `` ` - = [ ] \ ; ' , . / `` and their shifted characters (`~ _ + { } | : " < > ?`, and `! @ # $ % ^ & * ( )` on the digits). A shifted character or a capital letter is sent with Shift, as typed: `_` is `key: "_"`, `code: "Minus"`, `shiftKey: true`. DOM code names work too: `Period`, `Minus`, `Slash`, `Comma`, `Semicolon`, `Quote`, `Backquote`, `Equal`, `BracketLeft`, `BracketRight`, `Backslash`
- A bare capital or shifted symbol (`A`, `?`, `_`) implies Shift; shortcuts take their modifiers from `--modifiers`: `bdg dom press-key '#t' / --modifiers ctrl`
- An unknown name (exit 81) suggests only the closest names (`Entr` suggests `Enter`, `Spce` suggests `Space`); short or distant input lists the key groups, and an empty name says `Key name required`

#### DOM action result fields

Fields of the `--json` `data` of the DOM actions that the sections above do not name. A field marked `?` is absent when it does not apply; a field of the form `x?: true` (`settled: false`, `effect: "none"`, `fetchInterception`) is never present with another value, so absent means not set.

- `fill`: `elementType` (tag name of the field; ` (via label)` is added when a `<label>` was filled through its control, and ` in the shadow root of <host>` when the field sits in a shadow root), `inputType` (its `type` attribute, `null` for a field without one), `checked` (checkbox and radio state after the fill), `fileInput: true` (a file input, filled through CDP), `matchCount` (elements the selector matched)
- `click` and `hover`: `elementType`, `matchCount`, `action` (`click`, `double`, `right` or `hover`), `method` (`mouse` for real mouse events, `dom` for the `click()` fallback), `scrolledBy` (absent when the page did not move)
- `hover --off`: `{ "pointer": "off" }` (the mouse left the page); there is no element, so no other field
- `press-key`: `elementType` (the tag name; ` (via label)` is added when the key went to the control a label points to, and ` in the shadow root of <host>` when the element sits in a shadow root), `matchCount`
- `scroll`: `scrollType` (`element`, `position` or `offset`), `scrolledTo` (`{ x, y }`, the final position), `scrolledBy` (`{ x, y }`; only in `position` and `offset` mode), `viewportSize` and `pageSize` (`{ width, height }`, the numbers `dom layout` gives), `matchCount` (element mode)
- `click` and `submit`: `effect: "none"` when nothing was seen to change within about half a second (no navigation, message, request or DOM change); the no-effect verdict, absent otherwise and never reported for `hover`, `--right` clicks, `--no-wait`, `fill`, `press-key` or `scroll`

### Screen Capture

Capture screenshots of the current page. By default, images are auto-resized to fit within Claude Vision's optimal token budget (~1,600 tokens, 1568px max edge).

```bash
# Capture full page (default, auto-resized for Claude Vision)
bdg dom screenshot output.png

# Capture viewport only (.jpg/.jpeg files are JPEG, everything else PNG;
# --format png|jpeg|jpg must match the extension)
bdg dom screenshot visible.jpg --no-full-page

# Full resolution (disable auto-resize)
bdg dom screenshot full-res.png --no-resize

# Scroll to element before capture (captures viewport)
bdg dom screenshot footer.png --scroll "footer"

# One element: a selector or query index as the second argument (or --selector / --index)
bdg dom screenshot card.png ".card"
bdg dom screenshot card.png --selector ".card"
bdg dom screenshot card.png 2
bdg dom screenshot item.png --selector ".item" --index 2   # The third match
bdg dom screenshot btn.png "#submit" --padding 16         # 16px of page around it

# Custom quality
bdg dom screenshot high-res.jpg --quality 100

# A frame every second into a directory (--interval 100-60000 ms, --limit n: stop after the first n frames)
bdg dom screenshot ./frames --follow
```

**`--follow`:** Ctrl-C stops after the current frame, prints `Captured N frames` (`Captured 1 frame` for one) on stderr and exits 130; SIGTERM does the same and exits 143 (before #704 Ctrl-C exited 0 and SIGTERM killed the command with no output). With `--json` each frame is one envelope line and no `Interrupted` envelope follows. A `--limit` that is reached exits 0; a second Ctrl-C exits at once.

**Element screenshots:** the capture covers the element's border box plus what it paints beyond it: content that overflows (uncleared floats, absolutely positioned or transformed children, text such as descenders past a tight line height) and its own box shadows and outline, so a focus ring is not cropped; `--padding <px>` adds page around it. A container whose floated content hangs out of it is not cropped to its heading; content an `overflow: hidden` ancestor cuts off and fixed descendants are left out. Human output then says `(grown from 940×37 to 940×285 to include what it paints outside its box (…))`, and with `--padding` how much page it added (`with 10px of page around it (--padding)`); JSON keeps the border box in `element.bounds` (page coordinates, like `dom layout`) and adds `element.captured` and `element.padding`; its `captureMode` is `"element"` (`"full_page"` or `"viewport"` for page captures). Elements of a scrolled page are captured where they are (the page scroll is taken into account); an element scrolled into view for the capture is scrolled back afterwards. An element larger than the viewport is captured with the page laid out at its current width without scrollbars, so centered content does not shift by half a scrollbar. An element given both as an argument and with `--selector`/`--index` must be the same one (exit 81 otherwise); `--selector` with `--index` picks that match of the selector.

**Auto-resize behavior:**
- Images exceeding 1568px on longest edge are scaled down
- Tall pages (aspect ratio > 3:1) automatically capture viewport only
- Use `--no-resize` for full resolution when needed; human output says when an image was scaled (`scaled from 1280×2777 to 723×1568; --no-resize for full size`)
- A page too tall for a full-page capture (common with `--mobile`) is captured as the viewport only, and the output says so with the way to the full page (`viewport only - page too tall; --no-resize captures the full page`; `fullPageSkipped.reason: page_too_tall` and `warning` in `--json`)
- Token estimates account for device pixel ratio (Retina displays)

**Emulation during a capture:** a capture may change the page's emulation (a pixel ratio of 1 on a high-DPI or `--mobile` page, which also turns touch off; the viewport and scrollbars for an area beyond the viewport) and puts it back before it ends, however it ends. After a capture beyond the viewport (a full page, an element larger than the viewport), the page is laid out again with its scrollbars, so `innerWidth`/`clientWidth` read as before. That takes two real resizes (the viewport 1 px taller, then back), so the page's `resize` handlers and height-based media queries run; in a `--mobile` session the pixel ratio and touch the capture dropped come back with the session's emulation. Other page commands (`dom`, `page`, `cdp`, from any terminal) wait until it is back (at most 15 s; another screenshot waits until it is done), so none sees the capture's emulation; the wait counts toward the command's 30 s timeout. `status`, `peek` and the telemetry lists do not wait. Ctrl-C on a single capture (not `--follow`, which stops after the current frame) exits 130 at once (SIGTERM 143), also while the element is looked up, with the error envelope under `--json` like any interrupted command (its own message: `Screenshot cancelled`); the daemon then skips the capture if it has not started and only puts the emulation back.

## Network Commands

### List Network Requests

List and filter captured network requests using Chrome DevTools-compatible filter syntax.

```bash
# List recent requests (default: last 100); long URLs are cut in the middle,
# keeping the host, the start of the path and its end with the query
# (api.example.com/v1/users/…/orders?page=2); --verbose shows them whole.
# URLs are shown without user:pass@ and with credential parameters as ••••
# (?access_token=••••); --include-sensitive shows the parameters, with a warning
bdg network list
bdg network list --include-sensitive

# Show all requests
bdg network list --last 0

# Filter by status code
bdg network list --filter "status-code:>=400"      # Errors (4xx, 5xx)
bdg network list --filter "status-code:200"        # Only 200 OK
bdg network list --filter "status-code:>=500"      # Server errors only

# Filter by domain (supports wildcards)
bdg network list --filter "domain:api.*"           # API subdomain
bdg network list --filter "domain:*.example.com"   # All subdomains
bdg network list --filter "!domain:cdn.*"          # Exclude CDN
bdg network list --filter "domain:localhost:3000"  # One host and port
bdg network list --filter "url:access_token"       # Part of the URL (query included)

# Filter by HTTP method
bdg network list --filter "method:POST"
bdg network list --filter "method:DELETE"

# Filter by MIME type
bdg network list --filter "mime-type:application/json"
bdg network list --filter "mime-type:text/html"
bdg network list --filter "mime-type:image/*"         # Any image type

# Filter by response size
bdg network list --filter "larger-than:1MB"
bdg network list --filter "larger-than:100KB"

# Filter by duration (ms or s)
bdg network list --filter "duration:>1s"
bdg network list --filter "duration:<=200ms"

# Filter by response headers
bdg network list --filter "has-response-header:set-cookie"
bdg network list --filter "has-response-header:content-security-policy"

# Filter by blocked cookies (see "Blocked cookies" under Get full details)
bdg network list --filter "has-blocked-cookies:*"              # Any cookie blocked
bdg network list --filter "has-blocked-cookies:not-sent"       # A stored cookie was not sent
bdg network list --filter "has-blocked-cookies:*SameSite*"     # By reason
bdg network list --filter "has-blocked-cookies:session*"       # By name (the first 5 per request)

# Filter by state
bdg network list --filter "is:from-cache"          # Cached responses
bdg network list --filter "is:running"             # In-progress requests
bdg network list --filter "is:failed"              # No response (DNS, refused, aborted, blocked)

# Filter by URL scheme
bdg network list --filter "scheme:https"
bdg network list --filter "scheme:wss"             # WebSocket secure

# Combine multiple filters (AND logic)
bdg network list --filter "domain:api.* status-code:>=400"
bdg network list --filter "method:POST mime-type:application/json"

# Use presets for common filters
bdg network list --preset errors                   # status-code:>=400
bdg network list --preset api                      # resource-type:XHR,Fetch
bdg network list --preset large                    # larger-than:1MB
bdg network list --preset cached                   # is:from-cache
bdg network list --preset documents                # resource-type:Document
bdg network list --preset media                    # resource-type:Image,Media
bdg network list --preset scripts                  # resource-type:Script
bdg network list --preset pending                  # is:running
bdg network list --preset failed                   # is:failed
bdg network list --preset slow                     # duration:>=1s (a request still pending for 1 s counts)

# Combine preset with additional filters
bdg network list --preset api --filter "status-code:>=400"

# Requests of the current page only, or of every page
bdg network list --page current                    # Default for --preset errors, failed, slow
bdg network list --preset errors --page all        # Include earlier pages' errors
bdg network list --filter "page:current"           # Same, inside the DSL
bdg network list --filter "!page:current"          # Only earlier pages

# Order: largest or slowest first, or by start time
bdg network list --sort size --last 5              # The 5 heaviest requests
bdg network list --sort duration --last 10         # The 10 slowest
bdg network list --sort start

# Filter by resource type (alternative to --filter)
bdg network list --type XHR,Fetch
bdg network list --type Document,Script

# Stream in real-time
bdg network list --follow
bdg network list --follow --filter "status-code:>=400"

# Verbose output (full URLs)
bdg network list --verbose

# JSON output
bdg network list --json
```

**Current page or all pages.** The list keeps the session's requests across navigations, so after leaving a page its 404s are still there (START negative). `--page current` lists only the requests of the page currently loaded (its navigation; requests of another tab before `bdg page switch` count as earlier pages), and `--page all` every request. `--preset errors`, `failed` and `slow` default to `current`, since an earlier page's error read as the current page's; other presets, `--filter` alone and no filter default to `all`. When requests are left out the list ends with `3 requests from earlier pages hidden (--page all)`, and `--json` has `page: "current"` and `hiddenEarlierPages: 3` (`filteredCount` counts the current page). The DSL key `page:current` filters the same way inside `--filter`; `!page:current` keeps only earlier pages. An unknown value exits 81 with a suggestion (`Use current or all (did you mean current?)`).

**Sorting.** `--sort size` (bytes transferred) and `--sort duration` list the largest or slowest first (with `size` pending requests are last; with `duration` a request that has not finished is ranked by its elapsed time), and `--last n` then keeps the top n: `--sort size --last 5` is the 5 heaviest. `--sort start` orders by start time, with `--last n` keeping the latest n as without `--sort`. The header says the order (`NETWORK REQUESTS (5 largest of 42)`, `(42, slowest first)`), and `--json` has `sort` with `requests` in that order. **Pending requests (#861).** With `--sort duration` or `--preset slow` (`duration:>=1s`), a request that has not finished is ranked and matched by its elapsed time (now minus its start): a 25 s XHR comes before a 4.5 s stylesheet, and `--preset slow` lists a request pending for over a second. Its row shows `≥25.0s` in the TIME column next to `PND` (`≥` because it is still running). `--json` gives that request `pending: true` and `elapsedMs` (ms); `duration` stays absent. These two fields appear only with `--sort duration` or `--preset slow`, not in a plain list. A `--filter duration:...` you write behaves as before (it never uses the elapsed time of a request that has not finished; `!duration:>1s` keeps it). `--follow --preset slow` streams finished requests only, so a pending one is not shown until it ends. The header counts (`N slowest of M`, `matching`) include it.

Sorting comes after the filters, `--type` and `--page`; it does not apply to `--follow` (exit 81). `--follow` streams the requests of every page in capture order: a preset's `current` default does not apply there, and `--page` with `--follow` exits 81. A sorted list of all pages that includes requests of earlier pages ends with `3 requests from earlier pages included (--page current)` (`earlierPagesIncluded` in `--json`); add `--page current` to list the current page only.

**Columns:** `START` is when the request started, counted from the start of the current page (its document request, the latest main-frame navigation): `+0.0s` for the document, `+1.2s` for a request 1.2 s later, whole seconds from 100 s (`+250s`) and minutes from 1000 s (`+17m`); requests of earlier pages are negative (`-35.2s`). It uses Chrome's own timestamps, so it is exact to the millisecond. `TIME` is how long the request took (`-` while pending). The method column widens for `OPTIONS`. JSON fields behind the column (`bdg network list --json`):

- `data.requests[].timestamp` - absolute start, epoch ms (when bdg saw the request start)
- `data.requests[].sentTime` - start in Chrome's monotonic clock, seconds (precise; only differences are meaningful)
- `data.requests[].navigationId` - the main-frame navigation (page load) the request belongs to; the highest one is the current page
- `data.pageStart` - `{ timestamp, sentTime? }` of the current page's document request, which `START` counts from (absent when nothing was captured)

So a request's START in ms is `(sentTime - pageStart.sentTime) * 1000`, or `timestamp - pageStart.timestamp` without `sentTime`.

A request on which Chrome blocked a cookie ends with `⚠ cookie blocked` (`bdg network details <id>` says which and why). To keep the list small, `network list --json` and `peek --json` carry a summary instead of the full list: `blockedCookieSummary: { count, kinds, reasons, names }`, with the number of blocked cookies (omitted ones included), every kind and reason among them, and the first 5 names; `network details --json` has all of them (`blockedCookies`).

```text
[ID]         START STS METH    TYP     SIZE   TIME  URL
[17380.1]    +0.0s 200 GET     DOC   1.4 KB  345ms  www.saucedemo.com
[17380.20]   +0.4s 204 OPTIONS OTH        -   95ms  events.backtrace.io/api/uniqu…UNIVERSE&token=TOKEN
[17380.27]   +2.2s 200 GET     IMG    392 B  144ms  www.saucedemo.com/assets/sl-404-Cq1a9k9X.jpg
```

**Filter Syntax Reference:**

| Filter | Description | Examples |
|--------|-------------|----------|
| `status-code:<op><n>` | HTTP status code | `status-code:404`, `status-code:>=400` |
| `domain:<pattern>[:<port>]` | Domain with wildcards; with a port only that port matches (a URL without one counts as 80 for http, 443 for https); IPv6 in brackets; a port outside 1-65535 exits 81 | `domain:api.*`, `domain:*.example.com`, `domain:localhost:3000`, `domain:[::1]:8080` |
| `url:<text>` | Case-insensitive part of the URL as shown (scheme, host, path, query, fragment). With `*`, the whole URL must match the pattern, as `domain:` matches a host: `url:*api*v2*`, not `url:api*v2`. Masked values and `user:pass@` are not in the shown URL, so they never match; `--include-sensitive` shows the query and fragment values (`network har` matches the URL as the HAR writes it, `[REDACTED]` unless `--include-sensitive`). Path segments are not masked, so they match; `network list` shows a masked value as `••••`, but `network har` filters on the HAR's placeholder (`%5Bredacted%5D`). A word without `type:` (`--filter access_token`) exits 81 and suggests `url:access_token` | `url:access_token`, `url:/api/v2/`, `!url:cdn`, `url:*api*v2*` |
| `method:<method>` | HTTP method | `method:POST`, `method:DELETE` |
| `mime-type:<type>` | Response MIME type | `mime-type:application/json` |
| `resource-type:<types>` | CDP resource type(s) | `resource-type:XHR,Fetch` |
| `larger-than:<size>` | Response size threshold | `larger-than:1MB`, `larger-than:100KB` |
| `has-response-header:<name>` | Has specific header | `has-response-header:set-cookie` |
| `has-blocked-cookies:<pattern>` | Chrome blocked a cookie whose kind (`set-rejected`, `not-sent`) or reason matches, or one of the first 5 names of the request's blocked cookies; `*` for any. Without a value it is an error suggesting `has-blocked-cookies:*` | `has-blocked-cookies:*`, `has-blocked-cookies:InvalidDomain`, `has-blocked-cookies:session*` |
| `is:from-cache` | Cached responses | |
| `is:running` | In-progress requests | |
| `is:failed` | Requests that got no response (DNS, refused, aborted, blocked) | |
| `scheme:<scheme>` | URL scheme | `scheme:https`, `scheme:wss` |

**Operators (for status-code and larger-than):**
- `=` - Equal (default)
- `>=` - Greater than or equal
- `<=` - Less than or equal
- `>` - Greater than
- `<` - Less than

**Negation:**
- Use `!` prefix to exclude matches: `!domain:cdn.*`, `!method:GET`
- Note: Use `!` instead of `-` to avoid CLI conflicts

**Size Units:**
- `B` - Bytes
- `KB` - Kilobytes (1024 bytes)
- `MB` - Megabytes
- `GB` - Gigabytes

### HAR Export

Export collected network requests as HAR 1.2 format (HTTP Archive).

```bash
# Export from live session
bdg network har                           # Default: ~/.bdg/capture-2025-11-19-143045.har
bdg network har myfile.har                # Custom filename (relative or absolute path)
bdg network har ~/exports/debug.har       # Absolute path

# Export before stopping: telemetry lives in the session and is discarded by `bdg stop`
bdg network har final.har && bdg stop

# JSON output (for scripting)
bdg network har --json                    # Returns metadata about exported file (with sanitized: true/false)

# Keep credentials (redacted by default)
bdg network har --include-sensitive full.har
```

**Output:**
- Valid HAR 1.2 format compatible with Chrome DevTools and HAR Viewer
- Includes all request/response data (URLs, methods, headers, bodies)
- `response.bodySize` is the body as received (compressed when the server compressed it), without the headers that `headersSize` estimates (#796): Chrome's `encodedBodyLength` when it sends one, otherwise the bytes received minus the estimated headers (at least 0). A 304 or a response served from cache has `bodySize` 0. `content.size` is the decoded body; `network list` SIZE is still the bytes transferred, headers included
- **Sanitized by default**, like Chrome DevTools' export since Chrome 130. Values become `[redacted]` for:
  - `Authorization`, `Proxy-Authorization`, `Authentication`, `Cookie`, `Set-Cookie`, `X-*-Key`/`X-*-Token`/`X-*-Secret`/`X-*-Auth*` headers, headers with an `api-key`, `apikey`, `token`, `secret`, `jwt`, `subscription-key` or `session(-id)` segment, and headers named like a [secret field](#secret-field-names) (`X-Password`, `X-Pass`, `Sid`, `X-Credential`, `Cookie2`) (`WWW-Authenticate`, `Access-Control-Allow-Credentials`, `Signature-Input` and `Accept-Signature` are kept)
  - every cookie value
  - credential query and fragment parameters (`access_token`, `id_token`, `code`, `sig`, `key`, secret field names) in the request URL, `queryString`, `redirectURL` and `Location`/`Referer`/`:path`/`Content-Location`/`Refresh`/`Link` headers (`%5Bredacted%5D` in URLs), and a JWT in any other header
  - the user info of those URLs: `http://bob:pw@host/` is written `http://host/` (`//bob:pw@host/` too) (removed whole, as a user name may itself be a token)
  - credential fields of JSON (every primitive under such a name, at any depth), form-urlencoded (also when sent as `text/plain`, Rails-style `user[password]` names included) and multipart request bodies
  - the same fields of response bodies (`{"access_token":"[redacted]","expires_in":3600}`) and of WebSocket messages (`_webSocketMessages`; in a message that is neither JSON nor a form, a token-shaped credential after `Bearer` or `Basic` of any case too, so `bearer abc123` is redacted and `Basic information` is not); also truncated JSON, JSON encoded in a string value (`{"variables":"{\"password\":\"[redacted]\"}"}`, up to 3 levels), socket.io (`42["auth",{"token":"[redacted]"}]`, `42/chat,[…]`, `451-[…]`, Engine.io v3 `45:42[…]`) and SockJS (`a["…"]`) packets, server-sent events and NDJSON; base64 bodies with no, a generic (`application/octet-stream`), JSON, form or `text/event-stream` type and binary WebSocket messages are decoded when they are UTF-8 text, redacted and encoded again
  - any whole JWT (`eyJ….….…`) under any name: in a JSON string value (`"Bearer [redacted]"`, `"https://a/cb#id_token=[redacted]&state=1"`, only the JWT is replaced), a form or URL parameter value, a multipart part or a text body
  - in HTML response bodies (`text/html`, `application/xhtml+xml`), the `value` of an `<input>` that is `type=password` or `type=hidden` or whose `name`, `id` or `autocomplete` is a secret field name (`<input type="hidden" name="csrf" value="[redacted]">`; quotes kept, single-quoted and unquoted values, attributes in any order or case and tags split over lines included), and the text of such a `<textarea>`: the fields `dom get --raw` masks on the page. **The rest of the HTML stays as captured, inline scripts included**: a token in a `<script>` literal (`const t = '…'`) is exported (the success line and `log.comment` say so). The HTML is scanned as text, not parsed, in one pass: a `<select>`'s options and a tag broken by an unclosed quote are not judged; a control written inside a script string or HTML comment is masked too (harmless over-masking)

  Credential field names are the [secret field names](#secret-field-names) DOM masking uses; bare `code` and `key` count only in URLs.

  Unlike Chrome, which drops these headers and cookies, bdg keeps their names (and cookie attributes, header sizes). `log.comment` says the file was sanitized. JSON is not re-serialized: only the credential values are replaced, so 64-bit numbers, formatting, duplicate keys and a BOM or `)]}'` prefix stay byte for byte. A stray `"` in text ends at its line, so it hides nothing on the next lines. Kept as captured: other binary (base64) bodies, binary WebSocket messages that are not UTF-8, text that is not JSON, a form or HTML (apart from JWTs), and in an HTML body everything but the secret form-control values (inline-script tokens included). **Only JSON syntax is understood:** single-quoted strings, unquoted keys, JSONP (`callback({...})` as `text/javascript`) and `name:value` header lines such as STOMP `passcode:` are not redacted (a value right after a quoted credential key is, up to the next delimiter or space, so `{"token":abc def}` keeps `def`, and a token after `Bearer` in text is kept unless it is a JWT). A body or message the sanitizer fails on is replaced whole by `[redacted]`. `content.size` stays as captured; a WebSocket message bdg cut at 100 KB has `_truncatedFrom` (its original length). `--include-sensitive` writes every captured value.
- Written readable by its owner only (mode 0600)
- Complete timing breakdown: blocked, DNS, connect, SSL, send, wait, receive (#847). The phases are the ones `network details` shows: `blocked` is the time Chrome queued the request (connection limit, priority; 0 when none, also on a reused connection), proxy resolution counts as `connect`, `connect` includes `ssl` as HAR 1.2 says, and `time` is the sum of the phases, equal to `network details` `totalMs` (whole milliseconds; the rounding remainder is in `receive`, or `wait`), except when Chrome reports overlapping phases: then `time` is the sum of the phases, which HAR requires. `-1` marks a phase that did not happen (`dns`, `connect`, `ssl`). A request with no breakdown (cache, pending, failed, no timing) keeps `blocked`/`dns`/`connect`/`ssl` at `-1`
- Binary content automatically base64 encoded
- Creator and browser metadata included
- Server IP address and connection ID tracking
- Timing fields use `-1` for unknown values (HAR spec compliant)

**File Location:**
- Default: `~/.bdg/capture-YYYY-MM-DD-HHMMSS.har` (timestamped to prevent overwrites)
- Custom path: Use explicit filename argument

**Usage:**
- Drag and drop HAR file into Chrome DevTools → Network tab
- Open in online HAR Viewer: http://www.softwareishard.com/har/viewer/
- Analyze requests, headers, timings, and response bodies
- Share network captures for debugging

**Example workflow:**
```bash
# Capture session
bdg https://example.com --headless

# Export multiple snapshots during session
bdg network har snapshot1.har
# ... wait for more activity ...
bdg network har snapshot2.har

# Export final, then stop (the data goes away with the session)
bdg network har final.har
bdg stop
```

### HTTP Headers Inspection

Inspect HTTP request and response headers from captured network requests.

```bash
# Show headers from main page navigation (smart default)
bdg network headers

# Show headers from specific request ID
bdg peek --json | jq -r '.data.network[0].requestId'
bdg network headers <request-id>

# Filter to specific header (case-insensitive)
bdg network headers --header content-security-policy
bdg network headers --header Content-Type

# Combine request ID and header filter
bdg network headers <request-id> --header content-type

# JSON output for scripting
bdg network headers --json
bdg network headers --header content-security-policy --json | jq '.data.responseHeaders | to_entries[0].value'

# Main document headers (no id); the HTML body is in
# bdg network details <id> --body
bdg network headers

# Credentials as captured (masked as •••• by default)
bdg network headers <request-id> --include-sensitive
```

**Smart Defaults:**
- Without arguments, shows headers from the main page navigation (most recent Document request)
- Fallback: If no Document request found, uses most recent request with headers
- "Just works" philosophy - most common use case requires no configuration

**Output:**
- **Human-readable format** (default):
  - URL of the request
  - Status line: method, HTTP status and status text (`Status: GET 404 Not Found`), `FAILED (<reason>)` or `pending`
  - Response headers (alphabetically sorted)
  - Request headers (alphabetically sorted)
  - Request ID for correlation with `bdg peek` output
- **JSON format** (`--json` flag):
  - Structured data with `url`, `requestId`, `method`, `status?`, `statusText?`, `errorText?`, `requestHeaders`, `responseHeaders`, `masked?`
  - Ideal for scripting and automation
- **Credentials masked** (both formats): `Cookie`/`Set-Cookie` values, `Authorization` (scheme kept: `Bearer ••••`), API key, token and CSRF headers, and credentials in the URL and in `Location`/`Referer` are `••••`, as in `network details` (see [Get full details](#get-full-details)); a last line (`masked: true` in JSON) says so, and `--include-sensitive` shows them with a warning

**Use Cases:**
- Security auditing (CSP, HSTS, X-Frame-Options headers)
- CORS troubleshooting (Access-Control-* headers)
- Caching analysis (Cache-Control, ETag, Last-Modified)
- Content negotiation (Accept, Content-Type, Content-Encoding)

**Example workflow:**
```bash
# Start session
bdg https://example.com

# Quick check of main page security headers
bdg network headers --header content-security-policy
bdg network headers --header strict-transport-security

# Inspect specific request (XHR, fetch, etc.)
bdg peek --json | jq -r '.data.network[] | select(.url | contains("api")) | .requestId'
bdg network headers <api-request-id>

# Export all headers for analysis
bdg network headers --json > headers.json

# Stop session
bdg stop
```

### Cookie Inspection

List cookies for the current page or a specific URL. **Values are shown as stored**, HttpOnly session cookies included: `network cookies` has no masking and no `--include-sensitive` (unlike `network details` and `network headers`, which show cookie values as `••••`), so treat its output as you would the cookie jar.

```bash
# List all cookies
bdg network cookies

# Filter by URL
bdg network cookies --url https://api.example.com

# JSON output
bdg network cookies --json
```

## Debug Commands

### Logpoints: values at a source line

A logpoint logs expressions each time a line of a loaded script runs, without pausing the page (a conditional breakpoint whose condition logs and answers `false`). bdg sets it for you: no `Debugger.*` calls, no 0-based lines, no regex.

```bash
bdg debug log app.js:8 total discount "cart.items.length"   # lp1; each expression is its own argument and label
bdg dom click "#checkout"        # logpoint lp1 app.js:8: total=25 discount=0.5 cart.items.length=2
bdg debug hits                   # every stored hit (structured values with --json)
bdg debug list                   # id, place, state, expressions, hits, dropped, errors
bdg debug clear [id]             # one logpoint, or all
```

- `bdg debug log <file:line[:col]> [expr…] [--if <expr>] [--max <n>]`: `file` is the end of a script URL (`app.js`, `dist/app.js`, or a full URL; `?query` and `#hash` of the script URL are ignored); lines and columns are 1-based. A file that two directories share binds both; hits say which script they ran in (`url`), and an action report lists one line per script then (`logpoint lp1 util.js:3 [http://…/a/util.js]: which="a"`). No expression makes a hit counter (`debug list` shows `hits`: did this line run at all?). `--if` logs only when the expression is truthy; `--max` (default 100) caps the hits logged per page load, the rest are counted as `dropped`.
- Ids are `lp1`, `lp2`, … for the session. At most 10 logpoints (81 above); at most 100 hits are stored per logpoint and page load, and 1000 per logpoint over all page loads.
- `--json`: `log` gives `{ id, requested: { file, line, column? }, bound: [{ url, line, column }], state }` (`state` is `bound` or `pending`); `list` gives `{ logpoints: [{ id, file, line, expressions, state, bound, hits, dropped, errors, lastError? }] }` (`hits` and `dropped` are counted on the page now loaded, `hits` including those past `--max`); `hits` gives `{ hits: [{ id, ts, values, navigationId, url? }], omitted? }` (`url`: the script the line ran in, URL tokens masked) (the page now loaded, the newest 20; `--last n`, `--page all` for earlier loads); `clear` gives `{ cleared: [ids] }`. `values` is JSON by label (the expression text); what JSON cannot carry is `{ "$": "undefined" }` (also `NaN`, `bigint 12`, `function f`, `circular`, a class name for a DOM node or other instance, `Object` or `Array(n)` below depth 3); arrays keep 20 items, objects 20 keys, strings 10000 characters.
- `dom click`, `fill` and `press-key` add one line per logpoint that ran during the action: `logpoint lp1 app.js:8: total=25 discount=0.5 (2 hits)` shows the values of its first hit and the number of hits; at most 3 lines, then `+N more logpoints (bdg debug hits)`. JSON: `logpoints: [{ id, file, line, values, hits }]` and `moreLogpoints`, absent when none ran. Hits count by arrival at the session, like the console errors of the report. Logpoint hits never appear in `bdg console`. `bdg status` shows `Logpoints: n` (JSON `activity.logpoints`).
- A file no loaded script matches is always `pending` (exit 0), so a logpoint can be set before the click that loads a lazy chunk: it binds when the script loads. The result then also carries a warning with a suggestion from the loaded scripts (`Warning: No loaded script matches "ap.js" (12 loaded); the logpoint binds when one does. Did you mean: app.js?` on stderr; `--json`: `warnings`, with `state: "pending"`) so a typo is not silent; a loaded script with no code at the line, or a line past its last one, exits 83 with its last line; printed values are cut at 200 characters (`--json` has them whole); a second logpoint at the same place exits 84; a line without code that Chrome moves to the next one binds there (`lp1 bound at app.js:9 (asked 8)`, exit 0); an expression that is not valid JavaScript exits 81 with Chrome's message, and so does a location without a line, `--max` below 1, or an 11th logpoint; an unknown id in `clear` or `hits` exits 83.
- Error messages are cut at 500 characters. An expression that throws on a hit (a typo, a variable not in scope at that line) is counted on the logpoint (`debug list`: `errors`, `lastError`) and named in the action report (`logpoint lp1 app.js:8 threw ReferenceError: x is not defined`; JSON `error`, `errors` in its `logpoints` entry); the page is unaffected and the hit logs nothing.
- Every expression has its own try/catch: one that throws is reported as `label threw message` (JSON: `errors` by label on the hit, `failed` in the action entry) and the others still log; in `debug hits` an error hit shows too (a throwing `--if` guard as `threw …`, JSON `error`). A `const` or `let` declared on the logpoint's own line cannot be read there (Chrome's "Cannot access 'x' from debugger"); the message adds a hint to set the logpoint on the next line.
- The counters of `debug list` (`hits`, `dropped`, `errors`) are those of the page now loaded in the current tab: they start again on every page load and after a tab switch. A one-line handler binds at the start of its statement (`shop.js:22` is column 1): give `:col` (`shop.js:22:30`) to stop inside an arrow function body on the same line.
- Source maps: when no loaded script URL ends with the file, bdg reads the `sourceMapURL` of every loaded script (an external map is fetched by the daemon with a plain request, no cookies, 5 s and 50 MB at most, `http`/`https` only; an inline `data:` map is decoded in place), matches the file by suffix against the map's `sources` (resolved against `sourceRoot` and the map URL) and binds the **generated** line and column of the first mapping segment of that original line: `bdg debug log src/cart.ts:5 total` works on a bundle. With `:col` the segment at or before that original column is used. `list`, `hits` and the action report keep the original place (`src/cart.ts:5`); `--json` `bound` entries are the generated place (`url`, `line`, `column`) plus `source: { file, line }` (the matched map source and the original line). When several generated positions map to the original line, the first by generated position is used (a source in two bundles gets a breakpoint in each). An original line with no mapping (a type, an import, a blank line) exits 83 (`src/cart.ts has no code at line 1`); a map that cannot be fetched or parsed, or an indexed map (`sections`), is not used and the logpoint stays `pending` with a warning naming each such map and the reason; two original places that compile to the same generated position exit 84. A script with a map that loads later binds a pending logpoint when it is parsed; a rebuilt bundle (same URL, new content) is set again from its new map. A lookup waits at most 5 s for maps in all (slower ones go on loading and bind the logpoint when one names the file), and a place the compiler merged into another statement (the code after a `return` starts where the `return` ends, so Chrome cannot tell them apart) is set at the line's next own position, or exits 83 when there is none; two original lines that compile to one generated place exit 84. Known limits: values are those of the generated code (after minification `total` may be `e`; `names` are not used to translate expressions, and the bundle's text is not shown: read the generated place from `bound[]` (`url`, `line`, `column`) and fetch the bundle to find the names), maps behind a login cannot be fetched, and the map is read once per page load (indexes of maps already read are tried first, and when one names the file the other maps are not fetched; a failed read is tried again on the next `debug log`).
- Values are those before the line runs (`var total = …` shows `total: undefined`). Expressions run in the page and can change it. While a logpoint exists `debugger;` statements do not pause the page (pauses are skipped and any that happens anyway is resumed, your own breakpoints from `bdg cdp` or DevTools included). Logpoints survive reloads and same-site navigations until `bdg stop` or `debug clear`, and are set again on the tab the session moves to and back; `bdg stop` removes the binding, allows pauses and disables `Debugger` again, so an attached Chrome is left as it was. The hits come through a page global binding (`__bdg_lp_7c1f`) that the app can see or overwrite. The condition still runs for each hit (about 85 microseconds): `--max` protects the output, not the speed of a hot loop.

## Console Commands

### Smart Console Inspection

Inspect console messages with smart error/warning prioritization and deduplication.

```bash
# Smart summary (default) - current page, errors/warnings deduplicated
bdg console

# Show messages from all page loads (not just current)
bdg console --page all
bdg console --page current          # The default

# List all messages chronologically
bdg console --list
bdg console -l

# List the newest N messages (also without --list)
bdg console --last 50

# Stream console messages in real-time
bdg console --follow
bdg console -f

# JSON output with summary statistics
bdg console --json

# Stream one JSON record per line (see below; --follow --json prints the same)
bdg console --follow --ndjson

# Message texts whole
bdg console --list --full
```

**Default behavior:**
- `--last <n>` lists the newest N messages (like `--list`; without it the summary is shown)
- `[n]` in a list is the message's position in the session (what `bdg console details <n>` takes); when the page or level filter left messages out between listed ones, a note under the list says how many and why (`not listed in between: 1 message from another page load (--page all lists all)`)
- Shows messages from **current page load only** (most recent navigation)
- `--level <lvl>` says what it hid from the current page (`--page all`: all pages): `3 messages hidden by --level error (3 info)` under the header, `hiddenByLevel: { info: 3 }` in JSON (absent when none; `summary.total` counts the listed messages only).
- Errors deduplicated with occurrence count and source location; the newest 50 distinct errors and warnings are listed, with a note for the earlier ones (`(+70 earlier distinct errors; bdg console --level error --last 0 lists every one)`). JSON has the same 50 and `moreErrors`/`moreWarnings`; `--last <n>` sets how many (0 = all)
- Warnings listed with source location
- The session keeps the newest 10000 messages: past that the oldest are dropped, and `console`, `peek` and their JSON (`dropped`, `totals.consoleDropped`) say how many (`⚠ 2001 older console messages were dropped: bdg keeps the newest 10000`). `console` without `--page all` warns only while the oldest kept message is the current page's: otherwise the dropped ones came from earlier pages. Indices stay the same: `bdg console details <n>` with a dropped index says so
- Summary count of info/debug messages
- Message texts are cut at 200 characters followed by `… N more chars (use --full)`, in the summary, `--list` and `--follow`; in `--json` a text over 10000 characters is cut with `truncatedFrom` (its original length). `--full` prints them whole; `bdg console details <n>` shows one message whole
- **Objects automatically expanded** with nested structure visible

Use `--page all` to see messages from all page loads during the session. `--page` takes `current` or `all` in any case, as in `network list --page`; with `--follow` it chooses the backlog printed at start (the current page's, or every page's), and later messages of any page are streamed either way.

**Streaming records (`--follow --ndjson`, `--follow --json`):**

`bdg console --follow --ndjson` (and, since 1.0, `bdg console --follow --json`) prints one JSON object per line, with no envelope: a `page` record each time the stream is on another page, before the first message of that page, and a `message` record per console message. `--level`, `--page all`, `--last`, `--full` and `--include-sensitive` apply as with `--follow`.

- `{"type":"page","navigationId":N,"url":"…"}`: the URL is masked like every page URL (`--include-sensitive` shows the tokens; `user:pass@` is always removed). The stream starts with the record of the current page (of the first message's page with `--page all`); `url` is absent for a page the session has no record of; a page that logged nothing still gets its record, and so does each page the session passed through between two polls. A batch that spans two pages is split by the record in the right place.
- `{"type":"message","level":"error","text":"…","timestamp":…,"navigationId":N,…}`: the fields of an entry of `console --json` `messages[]`, with the console type as `level` (`type` names the kind of record, so the type moves to `level`). `level` has the values of `messages[].type` in `console --json` (`error`, `warning`, `info`, `log`, `debug`, `trace`, …); `--level` groups `log` with `info` and `trace` with `debug` when filtering.
- Usage errors (`--ndjson` without `--follow`, or together with `--json`: exit 81) and errors before the stream starts (no session: 83) are the one-line `--json` envelope with its exit code. Ctrl-C and SIGTERM end the stream with 130 / 143, no trailing record. A page crash is reported on stderr.
- `--json-batches` (deprecated, removed in 1.1): with `--follow`, one `{version, success, data}` envelope per batch of new messages (data as `console --json`, plus `pageCrashedAt`), what `--follow --json` printed before 1.0. Every envelope has a `warnings` entry saying it goes in 1.1. Without `--follow`, or together with `--ndjson`: exit 81.

```text
$ bdg console --follow --ndjson
{"type":"page","navigationId":1,"url":"http://localhost:8080/ndjson-start"}
{"type":"message","level":"log","text":"start message","timestamp":1760000000000,"navigationId":1}
{"type":"page","navigationId":2,"url":"http://localhost:8080/ndjson-quiet?token=••••"}
{"type":"page","navigationId":3,"url":"http://localhost:8080/ndjson-end"}
{"type":"message","level":"log","text":"end message","timestamp":1760000009000,"navigationId":3}
```

**Chrome Issues:**

Some causes of a page that looks or behaves wrong never reach the console; Chrome reports them in DevTools' Issues panel instead. `bdg console` lists the ones that matter in an `Issues` block after the errors and warnings, one line each: the reason, then the elements at fault or the file:line.

```text
Issues (2)
──────────────────────────────
• Page is in quirks mode (no <!doctype html>): layout differs from standards mode → https://example.com/
• Duplicate id on form fields: labels and autofill reach only the first → input#email, input#email
```

- Kept: quirks mode (no doctype), form markup errors (a label whose `for` matches no id or names a field's `name`, duplicate field ids, fields without a label, without id and name, `aria-labelledby` to a missing id, a label with nothing to label), stylesheets that failed to load (`@import`, `<link>`) and `@import` rules after other rules, `eval()`/`new Function()` and Trusted Types blocked by CSP, interactive content where HTML does not allow it (inside `<summary>`, `<option>`, `<legend>`, `<select>`), and cookies `document.cookie` could not set (with Chrome's exclusion reasons)
- Dropped as noise: performance hints (`document.cookie` reads), lazy-loaded images, third-party cookie phaseout warnings, cookie problems of requests, federated sign-in, deprecations, autocomplete advice, and CORS, mixed content and CSP URL violations (Chrome logs those to the console already). On bbc.com/news none of the roughly 800 issues Chrome reported in a test run were kept
- Issues belong to the page currently loaded: a navigation clears them. They describe the page as it loaded: an issue stays in the block after a single-page app removed its elements (`dom form` checks and leaves those out) Chrome reports each element of a kind, form errors twice; each kind is one issue with its elements (`input#email, input#email`; three named, then `+N more`)
- The block lists 8 issues with a note for the rest (`(+4 more; bdg console --json lists them)`). The session keeps the first 100 issues of a page and 20 elements of each; reasons and URLs are cut at 300 characters
- Cross-origin iframes (mostly ads and trackers) add none; issues of the page and its same-origin iframes are listed
- Not shown with `--level` or `--follow`. `--json` has `issues` (`code`, `type`, `text`, `nodes` with `backendNodeId` and `description`, `count`, `source` with 1-based `line`/`column`) and `issuesDropped`
- `bdg peek` counts them (`ISSUES: 2 (bdg console lists them)`, JSON `totals.issues`); `bdg dom form` shows form errors under the field at fault

**Object Expansion:**

Console messages with objects are automatically expanded to show nested values:

```text
# Before (without expansion)
[log] User: [object Object]

# After (with expansion)
[log] User: {name: "John", roles: ["admin", "user"]}
```

- Nested objects expanded up to 3 levels deep
- Arrays show actual contents: `[1, 2, 3]` instead of `Array(3)`
- Large objects truncated with `…` indicator
- Special types formatted: Date, RegExp, Error, Map, Set

## CDP Commands

### Protocol Introspection & Execution

Directly execute Chrome DevTools Protocol (CDP) methods and explore the available API surface.

```bash
# List all available domains
bdg cdp --list

# List methods in a domain (a domain name alone does the same)
bdg cdp Network --list
bdg cdp Network

# Search for methods by keyword (names, descriptions and common words:
# "viewport" finds Emulation.setDeviceMetricsOverride first; name matches come first)
bdg cdp --search cookie
bdg cdp --search viewport

# Describe a specific method (parameters and return types)
bdg cdp Network.getCookies --describe

# Describe a protocol type (enum values or object properties)
bdg cdp Network.CookieSameSite --describe

# Execute a method
bdg cdp Network.getCookies
bdg cdp Page.navigate --params '{"url": "https://example.com"}'
```

Without `--json`, discovery prints text (one line per domain or method, with the first sentence of its description; `--describe` lists parameters with `?` for optional ones) and a method call prints its result as indented JSON, or `<Method>: done (no result data)`. `--json` prints the response envelope (`data.methods`, `data.domains`, `data.result`, ...). A search with no match exits 0 (`count: 0`); an empty query exits 81, and `--search`, `--list`, `--describe` and `--params` cannot be combined (exit 81).

`--describe` expands a parameter whose type refers to an enum inline (`sameSite?: CookieSameSite (Strict|Lax|None)`, JSON `enum` and `ref: "Network.CookieSameSite"`) and shows the base type of other non-object types (`expires?: TimeSinceEpoch (number)`, JSON `refType`); object types are described with `bdg cdp <Domain.Type> --describe` (the output names the first one). Experimental parameters are tagged `(experimental)`. A method the protocol redirects to another domain shows the method that implements it and that method's parameters, which are the ones Chrome checks: `DOM.highlightNode` says `Implemented by Overlay.highlightNode (redirect), with these parameters:` and lists `highlightConfig` (JSON `redirect: { method, resolved: true, parameters }`). A redirect to a method the protocol lacks is shown as unresolved: `Page.deleteCookie` says `Redirect target Network.deleteCookie is not in the protocol (unresolved redirect)` (JSON `resolved: false`; the real method is `Network.deleteCookies`). The example fills required parameters with values that work as typed: realistic ones for common names (`width` 1280, `height` 800, `x`/`y` 100, `deviceScaleFactor`/`scale` 1, `timeout` 5000, `responseCode` 200, `url` `https://example.com`), else 1 for numbers (never 0, which often means "off"), `"example"` for strings.

bdg's protocol schema comes from the bundled devtools-protocol package, which follows Chromium's tip of tree, so it can lack methods your Chrome has and list methods it doesn't. A well-formed `Domain.method` that is not in the schema is sent to Chrome anyway, with a warning on stderr (`Warning: Storage.getRelatedWebsiteSets is not in the bundled protocol (devtools-protocol 0.0.1710668); sending it to Chrome as is`; JSON: the same text in the envelope's `warnings`, on success and on failure alike). A name 1 edit away from a bundled method or domain (2 for names over 5 letters, case ignored) is taken for a typo instead and exits 81 with `Did you mean:` (e.g. `Network.getCookes`); `--send-anyway` sends it as typed, with the same warning, for a method newer than the schema next to a bundled sibling (`getWindowBounds`/`setWindowBounds`). A name that is not `Domain.method`, names a type (`Network.CookieSameSite` without `--describe`) or is a blocked method exits 81 with or without the flag. Names are matched case-insensitively only for methods in the bundled schema (`network.getcookies` runs `Network.getCookies`); any other method is sent with its domain recased and its method name as typed, and CDP method names are case-sensitive. When Chrome has no such method (-32601) it exits 83, saying why as far as the schema tells: a method in the bundled schema gets `This Chrome doesn't implement <method> (…)` with a suggestion that this Chrome is older than the schema; a method of a bundled domain the schema lacks gets the same message, and when its name is all one case (`storage.getrelatedwebsitesets`) a reminder that names of methods bdg doesn't know are case-sensitive and lowerCamelCase; a domain the schema lacks too gets `Unknown CDP domain Foo: it is not in bdg's bundled protocol, and this Chrome doesn't implement Foo.bar (…)` with `Did you mean:` for a domain up to half its length off (`Ntwrk` → `Network`) and `bdg cdp --list`; a method redirected to one the protocol lacks (`Page.deleteCookie`) says `the protocol redirects it to Network.deleteCookie, which does not exist` and suggests `Network.deleteCookies` instead of blaming an older Chrome. A domain 1–2 edits from a bundled one is still taken for a typo before anything is sent (exit 81, see above); one further off is sent, since Chrome can have domains the schema lacks.

When Chrome rejects a call, the exit code says whose mistake it was: a node, target or frame that does not exist exits 83 (`DOM.getBoxModel: Could not find node with given id`, with a reminder that node ids come from `DOM.getDocument` or `DOM.querySelector` and are replaced by a new `DOM.getDocument` or a navigation); wrong or missing parameters exit 81 and point to `--describe`. A script that throws in the page (`Runtime.evaluate`, `Runtime.callFunctionOn`, ... answer with `exceptionDetails`) exits 91 with the exception, as `bdg eval` does. To change the viewport or color scheme, use `bdg page emulate` rather than `Emulation.*` calls (screenshots and `bdg status` follow it).

Ctrl-C (or SIGTERM) on a `Runtime.evaluate` or `Runtime.callFunctionOn` whose script still runs stops the script on the page, as for `bdg eval`: exit 130 with `The script was stopped on the page if it was still running; …`, and the next command answers at once instead of waiting out the script. The daemon stops it about half a second after the CLI goes away unless the page answers by then (a call with `awaitPromise: true` waiting on a promise is left alone), and a call queued behind another terminal's running script never stops that script. Other methods (`Page.navigate`, `Network.*`, `Runtime.awaitPromise`, `Debugger.evaluateOnCallFrame`, ...) are not stopped: their message says the call may already have reached the page.

A reply over 256 MiB (counted in characters of the serialized reply, the daemon's longest message) is refused with exit 81 and a hint to return less: `The reply is 300.0 MiB, over the 256 MiB limit` when the daemon received it, `Chrome could not send the reply: it is over Chrome's message limit (about 256 MiB of UTF-8 bytes; non-ASCII text reaches it with fewer characters)` when Chrome did not. Only a `Runtime.evaluate` without `awaitPromise` or a top-level `await` expression (a raw `Runtime.evaluate` has no REPL mode unless `replMode: true` is passed, so there `await 1` fails at once as a SyntaxError, exit 91; `await` in a string or comment does not count), in the page's main context (no `contextId`), and not held at a breakpoint is told so, about 13 s after the script ends; any other call over Chrome's limit (`awaitPromise:true` returning a big value, `callFunctionOn`, other methods) waits out the 30 s timeout (exit 110). A page already paused before the call started (no `Debugger.paused` event arrives during it), or paused by another CDP client while bdg's `Debugger` domain is not enabled, can still give a false exit 81 after about 13 s. Slice in the expression (`'x'.slice(0, 10000000)`) or pass `returnByValue:false` and read a smaller property. The same limit refuses any other command's reply (`network har --all`): exit 81, with a hint to narrow the command. A reply just under the limit (250 million characters) prints and exits 0 (about 5 s, 1.6 GB of memory).

**Event-Based Domains:**

Some CDP domains report through events rather than method responses. A call that returns nothing gets a note on stderr, and `--describe` shows the domain's note:

```bash
bdg cdp Audits.enable
# Audits.enable: done (no result data)
# (stderr) Enables the Audits domain. Issues will arrive via Audits.issueAdded events.

bdg cdp Tracing --describe
# ... Performance tracing. Call Tracing.start, perform actions, then collect the trace (Tracing.dataCollected events): bdg cdp Tracing.end --collect ...
```

| Domain | Behavior | How to get the data |
|--------|----------|---------------------|
| Tracing | Data via `Tracing.dataCollected` after `Tracing.end` | `Tracing.end --collect Tracing.dataCollected --until Tracing.tracingComplete --out trace.ndjson` |
| HeapProfiler | Snapshot via `HeapProfiler.addHeapSnapshotChunk` | `HeapProfiler.takeHeapSnapshot --collect HeapProfiler.addHeapSnapshotChunk --timeout 1000 --out heap.ndjson` |
| Fetch | Matching requests pause (`Fetch.requestPaused`) until answered | `--listen Fetch.requestPaused`, then `--events` (recipe below) |
| Audits | Issues via `Audits.issueAdded` events | `--listen Audits.issueAdded`, or `bdg dom audit` |
| Profiler | Data in the `Profiler.stop` response | Call start, perform actions, then stop |
| Overlay | Visual only, returns empty | Use `Overlay.hideHighlight` to clear |

### Collecting CDP events

IPC between the CLI and the daemon is request/response, so the daemon holds events and returns them with an answer. Two ways:

```bash
# One shot: subscribe, call the method, collect until --until arrives or --timeout passes
bdg cdp <Method> [--params <json>] --collect <Event>[,<Event>] [--until <Event>] [--timeout <ms>] [--out <file>]

# Buffered between commands
bdg cdp [<Method>] --listen <Event>[,<Event>]        # with a method: listening starts before it is sent
bdg cdp --events [<Event>[,<Event>]] [--wait <ms>]  # read and remove buffered events
bdg cdp --events --clear                            # discard them
bdg cdp --unlisten                                  # stop listening, discard the buffer
```

- **`--collect`** subscribes to the events before the method is sent and collects them until the `--until` event arrives (it is collected too, as the last event) or `--timeout` passes (in milliseconds: default 10000, 100 to 120000, whole numbers; seconds before 1.0, so a value below 100 such as `--timeout 5` exits 81 with the suggestion `Use --timeout 5000 (milliseconds since 1.0)`; values 100 to 120, the top of the old seconds range, are taken as milliseconds: multiply old values by 1000), at least until the method answered. Without `--until` it collects for the whole timeout. `--until` alone waits for that one event (`bdg cdp Page.reload --until Page.loadEventFired`). JSON: `data: { method, result, events: [{ method, params, ts }], count, complete }`, `ts` being when bdg received the event (epoch ms). A timeout before the `--until` event is not an error: exit 0, the events so far, `complete: false`, and a hint on stderr. A method that fails exits as without `--collect` and collects nothing. The daemon's 30 s command timeout is extended to `--timeout` plus 5 s.
- **Output is bounded**: without `--out`, events are kept to about 20000 characters of JSON (as `eval --json`). Later events are counted in `omitted` (with a hint), and a first event that alone is over it has its `params` replaced by the start of their JSON text (a string) with `truncatedFrom` (the full length). **`--out <file>`** makes the daemon write every event as one NDJSON line (`{"method","params","ts"}`) as it arrives, creating the directory, and returns `{ file, count, bytes }` instead of the events; use it for traces and heap snapshots (megabytes). The events go to a new temp file next to the target (`.<name>.<pid>.<n>.tmp`, created exclusively, never through a symlink), which replaces the file only once the command succeeded: a method that fails, or a write that fails, leaves a file already there as it was. **The events are written unredacted**: `Authorization`, `Cookie` and `Set-Cookie` headers, URLs with tokens and bodies as Chrome sent them (the masking of `network har` and `network details` does not apply), so the file is written `0600`, also over an existing file of another mode (the temp file is created `0600` and replaces the old inode; nothing is chmod-ed before the command succeeded). A symlink at the `--out` path to a regular file is written through (the link stays, the file it points to is replaced) when it is your own and points straight at the file; a symlink owned by another user, a symlink to another symlink, a FIFO, device, socket or dangling symlink is refused with exit 81, never replaced. Should the disk fall over 64 MB behind, further events are dropped and counted (`dropped`, `complete: false`) rather than held in the daemon's memory. `--events --out` removes events from the buffer only once the file is in place.
- **Cookies and auth headers** of a request arrive only in `Network.requestWillBeSentExtraInfo`, not in `Network.requestWillBeSent`.
- **`--listen`** keeps events in a buffer of at most 1000 events and 10 MB of event JSON (UTF-8); beyond either the oldest are dropped and counted (`dropped`). Another `--listen` adds events. **`--events`** returns the buffered events (all, or the ones named) in arrival order and removes them, within the same 20000-character budget: events that do not fit stay buffered (`remaining`, with a hint) for the next call, and `--out` writes them all. `--wait <ms>` (100 to 120000 milliseconds, or 0 for no wait; seconds before 1.0, so 1 to 99 exits 81 suggesting the value times 1000; 100 to 120, the top of the old seconds range, are taken as milliseconds: multiply old values by 1000) waits for a matching event when none is buffered; when none comes it returns no events with `waitedOut: true`, exit 0. `--events` and `--unlisten` exit 83 when nothing is listened to. The buffer ends with the session.
- **Event names** are checked against the bundled protocol, case-insensitively: a typo exits 81 with `Did you mean:` and the domain's events (`Unknown CDP event 'Tracing.dataColected'`), a method name exits 81 (`Tracing.end is a method, not an event`), and a well-formed name the protocol lacks is listened to as typed, with a warning (Chrome can have newer events).
- **Only events of the session page's own target are kept.** Events Chrome sends for attached child sessions (out-of-process iframes, or workers after `Target.setAutoAttach` with `flatten`) carry a `sessionId`, and `bdg cdp` cannot send commands to those sessions (so a paused request of a worker could not be answered anyway); they are left out. Same-process iframes are part of the page target and included.

**Performance trace** (loads in the DevTools Performance panel):

```bash
bdg cdp Tracing.start
bdg dom click "#run"                       # what you want to measure
bdg cdp Tracing.end --collect Tracing.dataCollected --until Tracing.tracingComplete --out trace.ndjson
jq -s '{traceEvents: [.[] | select(.method == "Tracing.dataCollected") | .params.value[]]}' trace.ndjson > trace.json
```

**Heap snapshot** (the chunks arrive before `takeHeapSnapshot` answers, so a short `--timeout` ends the collection right after it):

```bash
bdg cdp HeapProfiler.takeHeapSnapshot --collect HeapProfiler.addHeapSnapshotChunk --timeout 1000 --out heap.ndjson
jq -j '.params.chunk' heap.ndjson > page.heapsnapshot     # load in DevTools Memory panel
```

### Performance recipes

No `perf` command: most of it is `bdg eval` with a `PerformanceObserver` or raw CDP. For a full audit use Lighthouse or chrome-devtools-mcp. Each command below was run against a page and returns the shape shown.

```bash
# CDP metrics: empty until the domain is enabled (the empty result says so)
bdg cdp Performance.enable
bdg cdp Performance.getMetrics --json     # data.result.metrics: [{"name":"Timestamp","value":…}, …] (36 entries)

# Largest Contentful Paint: value and element (buffered, so it works after the load)
bdg eval 'new Promise(r => { new PerformanceObserver(l => { const e = l.getEntries().at(-1); r({ lcp: Math.round(e.startTime), el: e.element?.tagName }); }).observe({ type: "largest-contentful-paint", buffered: true }); setTimeout(() => r(null), 3000); })'
#   {"lcp": 44, "el": "H1"}   (null when the page painted no content)

# Cumulative Layout Shift (0 without shifts)
bdg eval 'new Promise(r => { new PerformanceObserver(l => r(+l.getEntries().reduce((s, e) => e.hadRecentInput ? s : s + e.value, 0).toFixed(4))).observe({ type: "layout-shift", buffered: true }); setTimeout(() => r(0), 1000); })'

# Long tasks (over 50 ms) and navigation timing
bdg eval 'new Promise(r => { new PerformanceObserver(l => r(l.getEntries().map(e => ({ start: Math.round(e.startTime), duration: Math.round(e.duration) })))).observe({ type: "longtask", buffered: true }); setTimeout(() => r([]), 500); })'
bdg eval 'const n = performance.getEntriesByType("navigation")[0]; ({ ttfb: Math.round(n.responseStart), domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) })'

# CPU profile of an interaction: start, act, stop (data.result.profile has nodes, samples, timeDeltas)
bdg cdp Profiler.enable && bdg cdp Profiler.start
bdg dom click "#load-orders"
bdg cdp Profiler.stop --json

# Throttling (undo with latency 0, throughput -1, rate 1)
bdg cdp Network.emulateNetworkConditions --params '{"offline":false,"latency":200,"downloadThroughput":51200,"uploadThroughput":51200}'
bdg cdp Emulation.setCPUThrottlingRate --params '{"rate":4}'
```

A trace that loads in DevTools is collected as events (see [Collecting CDP events](#collecting-cdp-events)):

```bash
bdg cdp Tracing.start   # ...act...
bdg cdp Tracing.end --collect Tracing.dataCollected --until Tracing.tracingComplete --out trace.ndjson
```

### Network recipes: mock, block, throttle

```bash
# Mock: answer a request with a 500 (or any status and body)
bdg cdp Fetch.enable --params '{"patterns":[{"urlPattern":"*api/orders*"}]}' --listen Fetch.requestPaused
bdg dom click "#load-orders"               # the request pauses ("1 request pending")
ID=$(bdg cdp --events Fetch.requestPaused --wait 5000 --json | jq -r '.data.events[0].params.requestId')
bdg cdp Fetch.fulfillRequest --params "{\"requestId\":\"$ID\",\"responseCode\":500,\"responseHeaders\":[{\"name\":\"Content-Type\",\"value\":\"application/json\"}],\"body\":\"$(printf '{"error":"boom"}' | base64)\"}"
# or let it through: bdg cdp Fetch.continueRequest --params "{\"requestId\":\"$ID\"}"
# or fail it:        bdg cdp Fetch.failRequest --params "{\"requestId\":\"$ID\",\"errorReason\":\"Failed\"}"
bdg cdp Fetch.disable && bdg cdp --unlisten   # Fetch.disable releases any request still paused

# Block URLs (requests fail with net::ERR_BLOCKED_BY_CLIENT)
bdg cdp Network.setBlockedURLs --params '{"urls":["*.png","*analytics*"]}'

# Throttle the network and the CPU
bdg cdp Network.emulateNetworkConditions --params '{"offline":false,"latency":400,"downloadThroughput":50000,"uploadThroughput":20000}'
bdg cdp Emulation.setCPUThrottlingRate --params '{"rate":4}'   # rate 1 resets
```

`Fetch.fulfillRequest` takes the body base64-encoded. Listen before the requests start: events sent before `--listen` are not kept. `Fetch.enable` without `patterns` pauses every request, the page's own document and scripts included. After `bdg cdp Fetch.enable` (and until `Fetch.disable`), a command that times out (e.g. `bdg page reload` whose document is paused) says so: `Command timeout (30s): Fetch interception may be enabled (bdg cdp Fetch.enable ran without Fetch.disable since): requests matching its patterns stay paused until continued, …` with `bdg cdp Fetch.disable` as the way out (exit 102). An action that returns with requests it started still pending says they may be paused: `(1 request pending, possibly paused by Fetch interception: bdg cdp --events Fetch.requestPaused)` in its still-changing note, or the same under its request list (JSON `fetchInterception: true`); `bdg peek` notes it under the network list.

## Maintenance

### Clean up stale sessions
```bash
bdg cleanup                     # Remove files left by a crashed session, kill its orphaned Chrome
bdg cleanup --force             # Kill a stuck session (daemon + its Chrome), then clean up
bdg cleanup --json              # JSON output
```

Once no daemon of the session runs, cleanup, and `bdg <url>` before it launches Chrome, kill every Chrome launched for its session directory (found by the `--bdg-session-dir` marker on its command line), also ones that `chrome.pid` no longer records. A daemon that still runs but lost its socket (`daemon.sock` deleted) is stopped by the next `bdg <url>` before it starts a new one, so the session never ends up with two daemons and two Chromes. A daemon removes only its own `chrome.pid` and metadata.

### Install the agent skill
```bash
bdg install-skill               # Copy SKILL.md to ~/.claude/skills/bdg and ~/.agents/skills/bdg
bdg install-skill --claude      # Only ~/.claude/skills (Claude Code)
bdg install-skill --agents      # Only ~/.agents/skills (Codex, Gemini CLI and other agents)
bdg install-skill --json        # JSON: data.skills[] with target, path, status (installed | updated | unchanged), backup
```
A copy that differs (an older version, or one you edited) is kept as `SKILL.md.bak` next to it before it is overwritten (replacing an earlier backup): the output says `previous copy kept in ~/.claude/skills/bdg/SKILL.md.bak`, JSON has its path in `backup`. Re-run after upgrading bdg. Exit 82 when a skill directory cannot be written; the other agent's skill is still installed, and the error lists it (JSON `skills`). A failed write leaves the copy and its backup as they were.

## Collection Options

**Note:** All three collectors (DOM, network, console) are enabled by default.
Network and console data stream continuously; DOM state is queried live with `bdg dom` commands.

### Basic Options
```bash
bdg localhost:3000 --port 9223              # Custom CDP port
bdg localhost:3000 --stop-after 30          # Auto-stop 30 s after the page loaded
bdg localhost:3000 --capture-all             # Include all data (disable filtering)
bdg localhost:3000 --user-data-dir ~/custom # Custom Chrome profile directory
```

Without `--headless`/`--no-headless`, Chrome gets a window when there is a display: on macOS unless the shell came in over SSH (`SSH_CONNECTION`, `SSH_TTY`) or `CI` is set (to anything but `false` or `0`); on Linux when `DISPLAY` or `WAYLAND_DISPLAY` is set (desktops, WSLg). Servers, containers and CI run headless. An agent running bdg unattended on a Mac should pass `--headless`.

Profiles bdg manages (`~/.bdg/chrome-profile`, a named session's profile) have the password manager and its leak check turned off, because their bubbles capture clicks in headless Chrome. A profile given with `-u`/`--user-data-dir` (or in `--chrome-flags`) is checked before Chrome starts: a path through a file or under `/proc`/`/sys` exits 81, an unwritable parent 82. bdg leaves such a profile as it is; turn them off there yourself (Settings > Passwords) if clicks stop reaching the page after a login.

### Advanced Options
```bash
# Chrome Options
bdg localhost:3000 --headless                   # Launch Chrome in headless mode
bdg localhost:3000 --no-headless                # Launch Chrome with a window
bdg localhost:3000 --chrome-ws-url 9222        # Connect to existing Chrome instance

# --chrome-ws-url takes the DevTools port of a running Chrome (9222, host:port or
# http://host:port; bdg looks up the browser URL in /json/version), the browser URL
# itself (ws://host:port/devtools/browser/<id>; bdg uses the first open tab, or opens one)
# or a page URL from /json/list (ws://host:port/devtools/page/<id>).
# Useful to log in by hand first (OAuth, passkeys) in a Chrome started with
# --remote-debugging-port=9222 --user-data-dir=<dir>, then attach bdg to it.
# The Chrome keeps running after bdg stop. --port, -u and --[no-]headless cannot be
# combined with it (exit 81; the running Chrome has its own); a stale browser id or a
# missing page id is refused (83); a port out of range or `host:` without a port is
# invalid (80); an HTTP server that is not DevTools (e.g. the app's port) is reported as
# "not a Chrome DevTools endpoint" (101); a Chrome or tab used by another running bdg
# session is refused (90). In status JSON, chromePid is null for an attached Chrome.

# Output Optimization
bdg localhost:3000 --max-body-size 10           # Set max response body size (MB, default: 5)
```

## Default Behaviors

Things bdg does without being asked, and how to change them:

- **Tracking and ad domains are not recorded**: requests to analytics, tag-manager, ad and social widget domains (Google Analytics/Tag Manager/Ads, DoubleClick, ad exchanges, Clarity, Bing, Facebook, TikTok, LinkedIn, Twitter, comScore, Nielsen, Chartbeat, Permutive, Optimizely, Adobe Analytics and similar) are dropped. Use `--capture-all` to record them
- **Large or binary response bodies are not fetched**: images, fonts, media and stylesheets get a placeholder body, as do bodies over `--max-body-size` (5 MB by default). `--capture-all` fetches them (within the size limit); HAR exports mark skipped bodies with a comment
- **The newest 10000 requests and 100 MB of request and response bodies are kept**: past 10000 finished requests the oldest are dropped (requests still in flight never are), and past 100 MB of stored bodies (request post data and response bodies together) the oldest bodies are replaced by a placeholder while their requests stay (`bdg network details <id>` then has `bodyNotCaptured: "evicted: total body budget (…)"` for a response body, `requestBodyNotCaptured` for a request body; the HAR gives the reason as the `comment` of `content` or `postData`). `network list` (`--follow` once, when it first happens), `peek` and `status` say so (`⚠ 2000 older network requests were dropped: bdg keeps the newest 10000`); JSON has the counts: `dropped` and `bodiesEvicted` (`network list`), `totals.networkDropped` and `totals.networkBodiesEvicted` (`peek`), `activity.networkRequestsDropped` and `activity.networkBodiesEvicted` (`status`); the body counts include request and response bodies
- **CDP messages up to about 256 MiB are read**: bdg accepts a message up to Node's longest string (about 512 MiB), but Chrome itself does not send one of 256 MiB or more (a `eval` result that large never arrives: the command exits 102 after about 15 s, or 81 with `--full`; the session keeps running). Large results are truncated in the output as usual
- **`console.group` headers are hidden**: the messages inside a group are kept; `--capture-all` keeps the group start/end entries too
- **Dialogs are accepted automatically** (in `bdg attach` sessions dismissed, see `--dialog`): `alert`/`confirm` are accepted and `prompt` is answered with its default value (`""` when it has none), so a dialog never blocks the page
- **One page is followed**: the session stays on its tab; links opening a new tab (`target="_blank"`, `window.open`) are not followed
- **`--stop-after <seconds>`** (1-3600) stops the session that many seconds after the page has loaded, as with `bdg stop`; the start output shows the time (`autoStopAt` with `--json`)
- **The CDP port is remembered**: without `--port`, the port is saved in `port.txt` and reused while it is free (and not claimed by another running session), so each session directory keeps its port

## Environment Variables

Which variables are public, internal or test-only, and what that promises, is in the [stability policy](#environment-variable-classes). The public ones:

- **`BDG_CHROME_FLAGS`**: extra Chrome flags for `bdg <url>`, space-separated (`BDG_CHROME_FLAGS="--ignore-certificate-errors --allow-insecure-localhost"`); `--chrome-flags` is added after them. There is no quoting, so a flag value cannot contain a space
- **`BDG_NO_SANDBOX`**: `1`, `true` or `yes` (any case) starts Chrome with `--no-sandbox` where its sandbox cannot work (Docker and root on Linux get it without the variable)
- **`BDG_IPC_TIMEOUT_MS`**: how long a command waits for the session, in milliseconds (default 45000; quick requests such as `status` wait at most 10000). A whole number from 1 to 2147483647; anything else (`abc`, `0`, `-5`, `1.5`, a larger number) fails the command with exit 81 before it contacts the session. An empty value counts as unset
- **`BDG_DEBUG`**: `1` prints debug lines on stderr, as `--debug` does; the lines themselves are not a stable format
- **`CHROME_PATH`**: the browser binary bdg launches (see `bdg <url>` above)
- **`BDG_SESSION`**, **`BDG_SESSION_DIR`**: session name and base directory (see Sessions above)
- **`NODE_COMPILE_CACHE`**, **`NODE_DISABLE_COMPILE_CACHE`**: bdg turns on Node's compile cache (compiled code in `node-compile-cache` under the OS temp dir, 8 to 10 ms faster per command). `NODE_COMPILE_CACHE=<dir>` moves it; `NODE_DISABLE_COMPILE_CACHE=1` turns it off. An unwritable cache directory is ignored and changes no output

Internal, not part of the stable contract:

- **`BDG_ATTACH_REQUIRE_WS_URL`**: test-only, for automated agents (not in `--help`). Set to anything but empty, `0`, `false`, `no` or `off`, `bdg attach` and `bdg attach <tab>` without `--chrome-ws-url` and `--user-data-dir` exit 81 before reading any `DevToolsActivePort` file, so a test never touches your everyday Chrome; with `--chrome-ws-url` or `--user-data-dir` attach works as usual

A request the running session does not know (it was started by an older bdg than the command or the type is mistyped) fails with exit 90 and the advice to run `bdg stop`, then `bdg <url>` again.

## Session Files

bdg stores session data in `~/.bdg/` (override with `BDG_SESSION_DIR`); a named session (`--session <name>`) uses `~/.bdg/sessions/<name>/` with the same files:

- **daemon.sock** - Unix socket for IPC; a session is running iff it accepts connections
- **daemon.pid** - Daemon process ID (informational)
- **session.meta.json** - Session metadata (Chrome PID, CDP port, target info)
- **chrome.pid** - Chrome launched by bdg, kept until Chrome is confirmed dead
- **daemon.log** - Daemon output, appended across sessions (moved to `daemon.log.1` once it exceeds 5 MB)
- **port.txt** - CDP port reused by the next session in this directory
- **chrome-profile/** - Chrome user data directory
- **downloads/** - Files a launched Chrome downloaded during sessions in this directory (kept after `bdg stop` and `bdg cleanup`; `--purge` deletes them with the named session's directory)

**Key Behaviors:**
- **One daemon = one session**: only `bdg <url>` starts the daemon; it exits when the session ends (stop, Chrome disconnect, or `--stop-after`)
- **One session per directory**: the daemon claims its socket atomically; a second `bdg <url>` for the same session reports the running one. Use `--session <name>` to run more (see [Multiple sessions](#multiple-sessions))
- **Commands without a session**: exit 83 ("No active session") without starting anything; `bdg status` reports `active: false` (exit 0)
- **Crash recovery**: files left by a killed daemon are cleaned up by `bdg status`, `bdg cleanup` or the next `bdg <url>`; an orphaned Chrome is killed only if its command line carries the `--bdg-session-dir=<dir>` marker bdg adds at launch

## Output Format

Every command that accepts `--json` (`-j`) prints exactly one response envelope to stdout.
It is indented when stdout is a terminal and on one line when it is piped or captured (agents, `| jq`), which saves the whitespace.
Human-readable logs and hints go to stderr.

### Success
```json
{
  "version": "x.y.z",
  "success": true,
  "data": { }
}
```

`data` is the command's result, for example `data.network` for `peek`,
`data.requests` / `data.totalCount` / `data.filteredCount` for `network list`, `data.nodes`
for `dom a11y tree`, and `data.targetUrl` / `data.port` / `data.chromePid` for `bdg <url> --json`.

### Error
```json
{
  "version": "x.y.z",
  "success": false,
  "error": "Invalid --port: \"abc\" is not an integer",
  "exitCode": 81,
  "suggestion": "Use a value between 1 and 65535"
}
```

`exitCode` always equals the process exit code (see `bdg --help --json` for the full list).
Usage errors such as unknown options or missing arguments are reported the same way, with exit code 81
and a `suggestion`: the closest option of the command for a mistyped one (`--sesion` → `Did you mean: --session?`),
otherwise `Run "bdg <command> --help" for usage`. Without `--json` the same two lines go to stderr.

In follow mode (`-f --json`), every refresh prints one complete envelope on one line (NDJSON).
When the session ends, it prints one error envelope and stops with exit 83; other failures (a busy
page, a timeout) print an error envelope per refresh and are retried.

Put `--json` after the command (`bdg peek --json`); `bdg --json peek` also works.

Bare `bdg --json` (or `-j`, with no command and no URL) is an error envelope: `success: false`, exit 81, suggesting `bdg <url>` and `bdg --help --json`. An empty `$URL` in `bdg $URL --json` therefore fails loudly instead of printing the help document; `bdg --help --json` is the machine-readable help.

### Warnings

`warnings` (an array of strings) says what to know about the run: the command line used an old spelling that still works while it is deprecated (one text per spelling, listed first; no old spelling is deprecated at the moment), and how the command ran despite something unusual, for example `--include-sensitive` output that holds credentials or a CDP method the bundled protocol lacks (one text per line of such a warning):

```json
{
  "version": "x.y.z",
  "success": true,
  "data": { },
  "warnings": ["Storage.getRelatedWebsiteSets is not in the bundled protocol (devtools-protocol 0.0.1710668); sending it to Chrome as is"]
}
```

The `warning` string field that also held the second kind in 0.x was removed in 1.0: `warnings` is the only one. It appears only when it has something to say (never `"warnings": []`), on success and error envelopes alike; in a follow mode that prints envelopes every line carries `warnings`, and the record streams with no envelope (`console --follow --json` and `--ndjson`) print each one as a `Warning: …` line on stderr instead, so stdout stays one record per line. Fields named `warning` inside `data` (for example `dom listeners`) are not envelope fields and are unchanged. Without `--json` each one is a `Warning: …` line on stderr, printed once before the command's output. An agent that sees `warnings` should switch to the new spelling.

### Renamed and deprecated names

Old spellings are hidden from `--help`, `--help --json` and "Did you mean" suggestions. A **deprecated** one works as before, with the warning above; a **removed** one exits 81 (`"bdg <url> --compact" was removed`, or `"<old>" was renamed to "<new>"`) with a suggestion, in its long and short form, before anything runs (`bdg <url> -t 5` starts no session). Every name below was removed in 1.0. An argument value that happens to equal an old name (`bdg eval tail`, anything after `--`) is never touched.

| Old spelling | Stage | Use instead |
|---|---|---|
| `bdg dom eval` | removed | `bdg eval` |
| `bdg dom pressKey` | removed | `bdg dom press-key` |
| `bdg network getCookies` | removed | `bdg network cookies` |
| `bdg details` | removed | `bdg network details <id>` for `bdg details network <id>`, `bdg console details <n>` for `bdg details console <n>`; the error names both |
| `bdg console --history` | removed | `bdg console --page all`; also for `-H` |
| `bdg network document` | removed | `bdg network headers` (no id: the main document) |
| `bdg dom audit --level` | removed | `bdg dom audit --wcag <level>` |
| `bdg dom get --nth` | removed | `bdg dom get --index <n>` |
| `bdg tail` | removed | `bdg peek --follow` |
| `bdg cleanup --aggressive` | removed | `bdg cleanup --force` |
| `bdg cleanup -f` | removed | `bdg cleanup --force` (`-f` means `--follow` everywhere else) |
| `bdg <url> --timeout` | removed | `bdg <url> --stop-after <seconds>`; also for `-t` (same unit, seconds) |
| `bdg attach --timeout` | removed | `bdg attach --stop-after <seconds>` (same unit, seconds) |
| `bdg <url> --all` | removed | `bdg <url> --capture-all`; also for `-a` (`--all` of the `dom` commands is unchanged) |
| `bdg stop --kill-chrome` | removed | `bdg stop` (it already closes the Chrome bdg launched, and only detaches from an attached one) |
| `bdg <url> --compact` | removed | Drop it (it had no effect) |
| `bdg cleanup --remove-output` | removed | Drop it (bdg no longer writes `session.json`) |

### Machine-readable help

```bash
bdg --help --json                # Compact: every command with its one-line description, arguments and flags, plus exit codes (~58 KB)
bdg dom query --help --json      # One command in full: option behaviors, defaults, choices, help text (examples), exit codes
bdg dom --help --json            # A group: its own options in full, its subcommands compact
bdg --help --json --full         # Every command in full at once (~120 KB)
```

The compact form has the same top-level fields as the full one (`command`, `exitCodes`, `taskMappings`,
`runtimeState`, `decisionTrees`, `capabilities`) plus `details`; its `command` tree has `name`,
`description` (first line), `arguments` (`"<selector> [index]"`), `options` and `subcommands`, leaving out
empty fields and the hidden global options (`--debug`, `-q`, `--session`, valid on every command). `options` is
one array shape in every help document, root included: `[{ flags, description, required, takesValue, optional }]`
(per-command help adds defaults, choices and `behavior` to each entry).

`bdg <unknown> --help --json` and `bdg <group> <unknown> --help --json` are error envelopes (`Unknown command`,
exit 81, with a did-you-mean), like `bdg <unknown> --json`. A command group run with `--json` and no
subcommand (`bdg page --json`) is exit 81 with `page needs a subcommand: info, navigate, …`. Per-command help has `name`, `version`, `description`, `path` (`"bdg dom query"`),
`command` and `exitCodes`. Help JSON is printed without indentation.

See [`src/types.ts`](../src/types.ts) for complete type definitions.

## Migrating from 0.x to 1.0

Every breaking change of 1.0.0 as `old → new`. The stability policy above applies from 1.0.0 on.

### Removed spellings

Each exits 81 (`INVALID_ARGUMENTS`) in human and `--json` mode before anything runs, naming the replacement; an old option that took a value consumes it, so the error is about the rename. In 0.x each worked with a warning, except the last two (`--compact`, `--remove-output`), which were already refused.

- `bdg tail` → `bdg peek --follow`
- `bdg details network <id>` / `bdg details console <n>` → `bdg network details <id>` / `bdg console details <n>` (the error names both)
- `bdg network document` → `bdg network headers`
- `bdg dom eval` → `bdg eval`
- `bdg dom pressKey` → `bdg dom press-key`
- `bdg network getCookies` → `bdg network cookies`
- `bdg cleanup --aggressive` → `bdg cleanup --force`
- `bdg cleanup -f` → `bdg cleanup --force` (`--force` stays; `-f` means `--follow` everywhere else)
- `bdg <url> -t` / `--timeout <s>` → `bdg <url> --stop-after <seconds>` (same unit)
- `bdg attach --timeout <s>` → `bdg attach --stop-after <seconds>` (same unit)
- `bdg dom audit --level` → `bdg dom audit --wcag <level>`
- `bdg dom get --nth` → `bdg dom get --index <n>`
- `bdg <url> -a` / `--all` → `bdg <url> --capture-all` (`--all` of the `dom` commands is unchanged)
- `bdg console -H` / `--history` → `bdg console --page all`
- `bdg stop --kill-chrome` → `bdg stop` (drop the flag: stop already closes the Chrome bdg launched and only detaches from an attached one)
- `bdg <url> --compact` → dropped (it had no effect; already refused in 0.x)
- `bdg cleanup --remove-output` → dropped (bdg no longer writes `session.json`; already refused in 0.x)

### Units

- `bdg cdp <Method> --collect/--until … --timeout <seconds>` → `--timeout <ms>` (whole milliseconds, 100 to 120000, default 10000; decimals such as `2.5` are no longer accepted)
- `bdg cdp --events … --wait <seconds>` → `--wait <ms>` (whole milliseconds, 100 to 120000, or 0 for no wait)
- Old seconds values 100 to 120 are now read as milliseconds (the top of the old range: multiply old values by 1000); values below 100 exit 81, and the suggestion names the converted value (`--timeout 5` → `Use --timeout 5000`)
- `--stop-after <seconds>` stays in seconds; every other `--timeout` and `--wait` of bdg is in milliseconds (`dom wait`, `dom submit`, as before)

### JSON shapes

- `--json` envelope `warning` (string) → removed; the text is in `warnings` only (old-spelling warnings first, then the command's own). `warning` fields inside `data` stay
- `dom query --json` `data.nodes[].nodeId` → removed; use `backendNodeId` (same value)
- `dom get --raw --json` `data.nodes[].nodeId` → removed; use `backendNodeId` (same value)
- `cleanup --json` `data.cleaned.output` → removed (it was always `false`)
- `console --follow --json` one envelope per batch → one record per line, the `--ndjson` shape (`{"type":"page","navigationId":N,"url":"…"}`, `{"type":"message","level":…,…}`); `--json-batches` keeps the old envelopes until 1.1, with a `warnings` entry in each
- `dom audit --json` `data.contrast.level` → `data.contrast.wcag` (`AA` / `AAA`, as `--wcag`)

### Exit codes

- the daemon's command timeout (`Command timeout (30s)`): exit 81 → 102 (`CDP_TIMEOUT`), now with a suggestion
- a command held by a navigation the server never answers (`dom click`, `hover`, `fill`, `press-key`, … after a click, submit or script started it): `Command timeout (30s)`, exit 81, after 30 s → `The page is not answering: it is still waiting for the server to respond to <url>`, exit 102, after about 5 s; `bdg cdp`, `dom wait`, `page navigate` and `page reload` are not failed this way
- `bdg stop` during such a navigation: about 31 s → under 1 s (the load is cancelled first), exit 0 as before
- `bdg page navigate` / `bdg page reload` after a held command: cancel the pending navigation and run (before: 30 s, exit 110)

### Action field names

`--json` of the DOM actions (`fill`, `click`, `hover`, `press-key`, `submit`, `scroll`, and `dom wait` for the last row); human output is unchanged except for the `dom submit` rows below.

- `triggeredRequestsOmitted` → `moreTriggeredRequests` (every action)
- `submitBlockedOmitted` → `moreSubmitBlocked` (`click`, `press-key`)
- `dom submit` `data.waitTimeMs` → `data.elapsedMs` (the name `dom wait` uses)
- `dom submit` `data.navigationOccurred` → removed; `data.navigation` carries the navigation (absent when the page did not navigate). Human output: a same-document submit no longer prints `Navigation: no`, and `Navigation: no` now appears on every submit without `navigation`
- `dom wait` timeout error envelope `pending` (array of requests) → `pendingRequests` (next to `pendingCount`); `data.loading.pending` of start, `page navigate`, `status` and `peek` is unchanged

## Related Documentation

- **Architecture**: [`docs/architecture/BIDIRECTIONAL_IPC.md`](architecture/BIDIRECTIONAL_IPC.md) - Daemon, CLI and IPC (bidirectional messages over the Unix socket)
- **Testing**: [`docs/quality/TESTING_PHILOSOPHY.md`](quality/TESTING_PHILOSOPHY.md) - Testing strategy
- **Release Process**: [`docs/RELEASE_PROCESS.md`](RELEASE_PROCESS.md) - How to release new versions
- **Docker**: [`docs/DOCKER.md`](DOCKER.md) - Running bdg in Docker containers
