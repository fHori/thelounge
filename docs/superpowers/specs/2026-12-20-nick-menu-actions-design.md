# User actions: design

Status: draft for review
Branch: `feat/nick-menu-actions` (worktree `/root/workspace/thelounge-nick-menu`), cut from `origin/master` at `7ddc8b99`

## Intent

Users build their own entries for the nick right-click menu. Right-click a nick, pick an entry, and the client runs what the entry describes with that nick filled in. This works like the user menus in HexChat and mIRC.

The request came from a user on a tracker network. They want to right-click a nick and send a message containing it to the current channel or a specific channel ("any raw IRC can be sent, like desktop clients"). The maintainer wants this to be broader than message templates. Users build custom functionality out of steps without writing code, and when steps aren't enough they write a script.

Two use cases anchor the design:

- **Report a nick (the original request, layer 1).** One entry sends `!report {nick}` to the current channel, a note to `#staff`, and a raw `/quote` line. It needs no script. This layer is the preview build the requester will test.
- **Payment return (layers 4 and 5).** Someone gifts you GiB through a banker bot. You right-click their message, and the script finds the banker's "has gifted N GiB" line among the next 5 messages, waiting for it if it hasn't arrived yet. It converts the amount at a fixed rate, asks for confirmation, and sends `!gift <nick> <n>Fl`. It remembers which banker lines were paid so a gift is never paid twice. The full script is under [Scripts](#scripts).

## Goals

1. Entries are defined in one place, a new Settings page, and each one can be limited to some networks.
2. An entry can send any input line, including commands such as `/msg`, `/mode`, `/kick` and `/quote`, to the buffer it was opened from or to a named target.
3. An entry can run several steps in order, and steps beyond "send" cover the common things custom code would otherwise do: open a URL, copy text, and ask for a value first.
4. Entries show only where they apply: network, channel and the user's own channel mode.
5. Entries follow the account across devices.
6. The data format is stable and versioned, so a later package API can register entries of the same shape.
7. An entry can run a user-written script in TypeScript syntax. It is isolated from the app and can only do what its API allows: send lines, read the channel's messages, ask, confirm, notify, keep small per-entry state and, if allowed, make web requests through the server to hosts the entry lists.

## Non-goals

- Running user code in the app's own page. The production CSP is `script-src 'self'` (`server/server.ts:654`) and stays that way. Scripts run only in the sandbox described under [Scripts](#scripts).
- The channel, network and message context menus. This covers the nick menu only.
- Submenus or nested groups in the context menu.
- A package or module API for registering entries. The format leaves room for one (goal 6). The theme module API (PR 87) is a long-running draft, and its v1 rules out sending IRC lines from client modules.
- Admin-defined entries pushed to all users.

## Anti-goals

- Changing the existing built-in items. `!u <nick>`, Slap, Tracker Profile, the group header and the mode, kick and ignore items stay exactly as they are, and so does the enhanced context menu setting that gates some of them.
- A value typed into an "ask" prompt, or a nick, producing an extra IRC line. Substituted values must never add a line break.
- Opening a non-http(s) URL (`javascript:`, `data:`) from an entry.
- A script reaching the app's DOM, cookies, socket, settings or other buffers, or sending data anywhere except through the API.
- A script freezing the tab. Infinite loops are cut off by a timeout.

## Approaches considered

1. **Command templates only (HexChat style).** A label, networks, and input lines with placeholders. This covers the original request and touches no security boundary. It can't open URLs, copy text, ask for input or show conditionally.
2. **User-built actions with typed steps and conditions. Picked.** Same base as 1. Each step has a kind (send, open URL, copy, ask), and an entry has conditions. This covers most of what custom code would do, without eval.
3. **Templates plus a code API for packages.** Users get 1, and admin-installed packages register entries in JS. It depends on the module API in PR 87, which won't merge for a long time, and it doesn't give users anything beyond 1.

The maintainer chose 2 ("user built actions are my thinking"). Eval in the app page was ruled out because of the CSP.

For scripts on top of 2, two ways were considered:

- **Sandboxed frame with a worker. Picked.** A separate page with its own CSP runs the code in an opaque-origin iframe and a Worker. It supports full modern JS and runs at native speed. The main page's only CSP change is `frame-src 'self'`.
- **A JS interpreter written in JS** (e.g. JS-Interpreter). It needs no CSP change, but it only supports ES5 (no `async`), it is slow, and its isolation is only as good as the library.

## Decisions made with the maintainer

- Entries show in the nick right-click menu only. The Settings page is called **User actions** (the maintainer felt "Nick menu" undersold it, since entries hold scripts too).
- Defined centrally in Settings, on a page of its own and not under Appearance, with per-network scoping on each entry.
- User-built actions first. Scripts come as an extra step kind for what steps can't express.
- Built-in items are left as they are.
- Scripts are written in TypeScript syntax. Types are stripped, not checked, at first, and type checking in the editor is a later, optional layer.
- Scripts may make web requests, but only through the server, to hosts the entry lists.
- For the payment return case: the banker line must mention the clicked nick, the script waits up to a minute for it, amounts round down, a confirm dialog shows before sending, and paid lines are remembered.

## Design

### Where it lives

- New Settings page **User actions**, path `user-actions`, in the "Behaviour" group in `client/js/helpers/settingsPages.ts`, with a menu icon in settings.css. Entries show in the nick right-click menu. Add a `settingsIndex` row so search finds it ("User actions", words: "nick menu right click context alias script").
- New setting `userActions` in `client/js/settings.ts`, a JSON string with default `""`, in the same style as `networkStyles`. Parse and serialize helpers live in a new `client/js/userActions.ts`, which drops bad entries instead of throwing.
- *Our call:* `sync: "always"`, like `highlights`. These are account behaviour, not device appearance, and a user who sets up staff actions on desktop expects them on their phone. The server never runs them.
- *Our call:* the server validates the setting in `setting:set` like `networkStyles` (`shared/customStyles.ts`, `server/server.ts` near line 1434). It accepts `""` or JSON with `v` and an `actions` array, and caps the total length at 64 KiB in a shared `isValidUserActions` that the client also calls. Every other synced free-text setting is capped the same way, and `sync: "always"` broadcasts this one even with sync off. The editor shows an error and keeps the unsaved edit when a save would go over the cap. Last write wins between devices.

### Data format (version 1)

```jsonc
{
  "v": 1,
  "actions": [
    {
      "id": "k3j9x",              // random, stable; used for keys and reorder
      "label": "Warn",           // menu text; may contain {nick}
      "networks": [],             // network uuids; empty = all networks
      "when": {                   // all optional; omitted = always
        "channels": "#staff #mod-*", // space-separated, * wildcard, case-insensitive; matches the buffer the menu opened in
        "in": "channel",          // "channel" | "query" | "any" (default any)
        "myMode": "%",            // minimum prefix the user needs in that channel
        "user": "any"             // "irc" | "bridged" | "any" (default any)
      },
      "confirm": false,           // show the confirm dialog before running
      "steps": [
        {"kind": "ask", "name": "reason", "label": "Reason"},
        {"kind": "send", "to": "", "text": "!warn {nick} {reason}"},
        {"kind": "send", "to": "#staff", "text": "warned {nick}: {reason}"},
        {"kind": "url", "url": "https://tracker.example/user/{nick}"},
        {"kind": "copy", "text": "{nick}"}
      ]
    }
  ]
}
```

- Order in `actions` is menu order.
- Unknown keys are kept on save, so a newer version's data survives an older client. Unknown step kinds are skipped at run time and shown as "Unsupported step" in the editor.
- A missing or different `v`: if `v` is greater than 1, the page shows the entries read-only with a note that a newer version made them.

### Steps

| kind | fields | behaviour |
|---|---|---|
| `send` | `to`, `text` | `to` empty: emit `input` with `target` = the buffer the menu opened from and `text` = the expanded line, exactly as if typed there, so commands work (`/quote PRIVMSG ...` for raw IRC). `to` set: send `/msg <to> <text>` from that buffer. `text` may hold several lines. Each line is a separate `send`, and blank lines are skipped. |
| `url` | `url` | Placeholders are URL-encoded. Opened with `window.open(url, "_blank", "noopener")` only if the expanded URL is `http:` or `https:`. Otherwise the step is skipped. |
| `copy` | `text` | Copies the expanded text with `navigator.clipboard.writeText`. Outside a secure context the step is skipped. |
| `ask` | `name`, `label`, `default` | Opens a one-line prompt dialog. Cancel stops the whole action. The answer becomes `{name}` for later steps. |

Steps run in order. A `send` step emits on the socket without waiting for a server reply.

### Placeholders

`{nick}` (the clicked nick, or the site username for a user bridged from a tracker shoutbox), `{tracker}` (that tracker's key, empty for IRC users), `{channel}` (the buffer name, empty in a lobby), `{me}` (your current nick on that network), `{network}` (network name), plus any `ask` names. An unknown `{word}` is left as typed. `{{` and `}}` give literal braces.

Line-break safety: in `send` steps every substituted value has `\r`, `\n` and `\0` removed before it is inserted. Line splitting happens on the template before substitution, never after.

### Which entries show

An entry shows when all of these hold:

- `networks` is empty or contains the network's uuid;
- `when.in` matches the buffer type (a lobby or special buffer counts as neither channel nor query, so it only matches `any`);
- `when.channels` is empty or matches the buffer name;
- `when.myMode` is empty or the user's highest prefix in that channel ranks at or above it under the network's `PREFIX` order. In a query this condition fails;
- `when.user` is `any`, or `irc` for a normal nick, or `bridged` for a user bridged from a tracker shoutbox (the `tracker` field the menu already receives). *Our call:* this is in v1 so the format doesn't change later. The request comes from a tracker network, where `!warn {nick}` to a bot makes sense for a bridged user but `/kick {nick}` doesn't.

**Origin buffer.** *Our call, part of layer 1:* "the buffer the menu opened from" is the clicked nick's own network and channel, not the active buffer. `Username.vue` already sends `network` and `channel` with `contextmenu:user`, but `openUserContextMenu` in `ContextMenu.vue` ignores them and uses `store.state.activeChannel`. Change it to use the event's network and channel when present, and fall back to the active buffer otherwise. `Mentions.vue` renders `<Username>` without them, and mentions span every network, so pass each mention's own network and channel there. If neither is known, the custom block is left out of the menu. The built-in items keep working as they do today. Without this change, a user-built `/kick` or `/quote` from the Mentions panel would go to whatever buffer is open behind it, possibly on another network.

### Menu placement

`generateUserContextMenu` gets a new block of matching entries, placed after "Direct messages" and the enhanced extras (Slap) and before the divider ahead of "User information". The block has a divider on each side and is omitted when nothing matches. Each item uses class `action-custom` and its expanded label. If the label is empty after trimming, the item shows the first send line, cut to 40 characters.

### The Settings page

- A list of entries in menu order, each row showing the label, a network summary ("All networks" or names) and drag handles to reorder (`Draggable.vue` exists). A row can be edited, duplicated or deleted. Deleting asks for confirmation.
- **Add** opens the editor inline: label, networks (an "All networks" toggle, otherwise a checklist of the user's networks by name), conditions (collapsed by default), confirm toggle, and a step list with add, remove and reorder. Each step has a kind picker with fields for that kind.
- **Preview** under the editor: pick a nick (free text, default your own nick) and see each step expanded for the active buffer.
- Saving writes the whole setting. A network uuid that no longer exists is shown as "Removed network" and kept until the user edits that entry.
- Copy follows the fork's terse UI rules: short labels, help only where needed, no text under 12px.

### Scripts

A `script` step: `{"kind": "script", "code": "<TypeScript source>", "hosts": ["api.tracker.example"], "reads": true}`. It can be mixed with other steps in an entry, and placeholders are not expanded inside `code`.

**Sandbox.**
- The server serves `/script-sandbox` (an HTML page and its JS) with its own CSP: `default-src 'none'`, `script-src 'self' 'unsafe-eval'`, `worker-src blob:`, and no `connect-src`, so the page can't make network requests.
- The main page CSP gains `frame-src 'self'`.
- The client creates one hidden `<iframe sandbox="allow-scripts" src="/script-sandbox">` on first use. Its origin is opaque: no access to the app's DOM, storage or cookies.
- Each run starts a Worker in the frame. The worker strips types from the code with Sucrase, which is loaded only in the sandbox, wraps the code in an `async` function with the API in scope, and runs it.
- A run is killed after a timeout. *Our call:* 2 minutes in total, enough for `wait`. The worker is terminated by the frame, so a busy loop can't block the app.
- All API calls are `postMessage` requests to the app, which checks them against the entry: `messages.*` only when `reads` is set, and `http.*` only to listed hosts.

**API (layer 4).** A `user-actions.d.ts` describes it and is the reference for the docs.

```ts
declare const nick: string;
declare const tracker: string | null;      // bridged shoutbox user's tracker
declare const channel: string;             // origin buffer name
declare const network: string;
declare const me: string;
declare const user: {modes: string[]; away: boolean; account: string | null};
declare const myModes: string[];
declare const message: Msg | null;         // the clicked message, null from the user list
type Msg = {id: string; from: string; text: string; time: number; type: string};

declare function send(line: string): void;               // as if typed in the origin buffer
declare function msg(target: string, text: string): void;
declare function ask(label: string, def?: string): Promise<string | null>;
declare function confirm(text: string): Promise<boolean>;
declare function notify(text: string): void;
declare function openUrl(url: string): void;              // http(s) only
declare function copy(text: string): Promise<void>;
declare const messages: {
  after(from: Msg, count: number): Promise<Msg[]>;
  before(from: Msg, count: number): Promise<Msg[]>;
  find(q: {after: Msg; within: number; wait?: number; where: (m: Msg) => boolean}): Promise<Msg | null>;
};
declare const storage: {get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void>};
```

- `send` and `msg` strip `\r`, `\n` and `\0`, so each call sends one line.
- `messages.*` read the origin buffer's lines that are loaded on the client, in order. `find` with `wait` also checks new lines in that buffer as they arrive, until the wait runs out. The `where` function runs in the worker. The app sends it the candidate lines and gets the match back.
- `storage` is per user and per entry, kept on the server and capped (*our call:* 64 KiB per entry, JSON values). It is cleared when the entry is deleted.
- **Message origin.** The nick menu opened from a message line must carry that message. Today `Username.vue` gets no message reference, so `Message.vue` passes `message` to `Username` for the sender's nick and it goes into the `contextmenu:user` event. From the user list or the Mentions panel, `message` is the clicked message where there is one, otherwise `null`.

**Web requests (layer 5).**
- `http.get(url, {headers})` and `http.post(url, {headers, body})` return `{status, text(), json()}`.
- The app sends the request over the socket, and the server makes it with `outgoingFetch(..., {publicOnly: true})` (`server/plugins/outgoingFetch.ts`), which refuses loopback and private addresses.
- The server only allows hosts in the entry's `hosts` list, sends no cookies, follows no redirects to unlisted hosts, times out (*our call:* 10 s), caps the response size (1 MB, text or JSON) and rate-limits each user (*our call:* 30 requests a minute).
- A new `config.js` option `scriptFetch` turns this off. It defaults to on for private instances and off for public ones, because the requests come from the server's IP.

**Permissions shown in Settings.** A script entry's row and editor show what it can do: "Reads messages" and "Can contact: …". These are taken from `reads` and `hosts`, so a pasted script shows its reach before it's saved.

**Editor.** In layer 4 the code is a monospace textarea, like the stylesheet editor, with syntax errors from Sucrase shown on save and on run. A run error shows as a toast with the message.

**Payment return example:**

```ts
const RATE = 10;          // GiB per Fl
const BANKER = "Banker";

if (!message) return notify("Right-click the nick on their message");

const gifted = /has gifted (\d+(?:\.\d+)?) GiB/i;
const line = await messages.find({
  after: message,
  within: 5,
  wait: 60_000,
  where: (m) => m.from === BANKER && m.text.includes(nick) && gifted.test(m.text),
});
if (!line) return notify(`No banker line for ${nick} in the next 5 messages`);

if (await storage.get(line.id)) return notify("Already paid for that gift");

const gib = Number(gifted.exec(line.text)![1]);
const n = Math.floor(gib / RATE);
if (!(await confirm(`Send !gift ${nick} ${n}Fl for ${gib} GiB?`))) return;

send(`!gift ${nick} ${n}Fl`);
await storage.set(line.id, true);
```

### Shipping order

1. **Send entries.** Data format v1 (full shape, so later layers add no migration), server validation, the origin-buffer fix, `send` steps, placeholders, network scoping, menu block, Settings page with list, editor and preview. This ships the original request.
2. **`ask`, `url` and `copy` steps, conditions (`when`), and the confirm toggle.** A prompt dialog component (one text field) next to `ConfirmDialog.vue`.
3. **Import and export.** Export selected entries as JSON text to share with other users, and import with network uuids cleared (import asks which networks to apply them to).
4. **Script steps.** The sandbox page and CSP changes, Sucrase in the sandbox, the API above without `http`, `storage` on the server, the message origin, permissions display, and `user-actions.d.ts`.
5. **Web requests from scripts.** `http.*`, the server proxy, its limits and the `scriptFetch` option.
6. **Optional: a code editor with type checking.** CodeMirror 6 with the TypeScript compiler lazy-loaded on the User actions page only, fed `user-actions.d.ts` for autocomplete and errors. Skippable.

Import and export (3) cover script entries too once 4 lands. An imported script entry shows its permissions before it's saved.

Each layer is its own PR.

## Testing

- Unit (mocha, `test/client/`): parse and serialize round-trip, dropping bad entries, keeping unknown keys, placeholder expansion including the line-break stripping and brace escapes, URL scheme check, entry filtering by network, buffer type, channel glob and mode rank.
- Unit for `generateUserContextMenu`: block position, absent block when nothing matches, built-ins unchanged with and without enhanced mode, `when.user` for bridged and IRC users.
- Origin buffer: a nick in Mentions or in a non-active buffer resolves to its own network and channel.
- Server: `setting:set` rejects malformed or oversized `userActions`.
- Scripts: the sandbox can't read `parent` or the app's cookies or storage and can't make network requests, a busy loop is terminated, API calls outside `reads` and `hosts` are refused, `send` strips line breaks, and the payment return script works against recorded lines, both with the banker line already present and with it arriving during `wait`.
- Web requests: private and loopback addresses and unlisted hosts are refused, the size, time and rate limits hold, and `scriptFetch: false` turns it off.
- A manual pass on the soju test bed with two networks to check scoping, `/msg` to another channel and `/quote`.

## Left to the builder

- Component structure of the Settings page and editor, and the icon.
- Id generation.
- Whether the prompt dialog is a new component or a generalised `ConfirmDialog`.
- Exact wording of labels and empty states, within the terse UI rules.
- The postMessage protocol between app, frame and worker.
- How `storage` is stored on the server (user file or the message database).
- Whether the sandbox frame is torn down when idle.
