# Nick menu actions: design

Status: draft for review
Branch: `feat/nick-menu-actions` (worktree `/root/workspace/thelounge-nick-menu`), cut from `origin/master` at `7ddc8b99`

## Intent

Users build their own entries for the nick right-click menu. Right-click a nick, pick an entry, and the client runs what the entry describes with that nick filled in. This works like the user menus in HexChat and mIRC.

The request came from a user on a tracker network. They want to right-click a nick and send a message containing it to the current channel or a specific channel ("any raw IRC can be sent, like desktop clients"). The maintainer wants this to be broader than message templates: users should be able to build custom functionality out of steps, without writing code.

## Goals

1. Entries are defined in one place, a new Settings page, and each one can be limited to some networks.
2. An entry can send any input line, including commands such as `/msg`, `/mode`, `/kick` and `/quote`, to the buffer it was opened from or to a named target.
3. An entry can run several steps in order, and steps beyond "send" cover the common things custom code would otherwise do: open a URL, copy text, and ask for a value first.
4. Entries show only where they apply: network, channel and the user's own channel mode.
5. Entries follow the account across devices.
6. The data format is stable and versioned, so a later package API can register entries of the same shape.

## Non-goals

- User-written JavaScript. The production CSP is `script-src 'self'` (`server/server.ts:654`). Running user code would need `unsafe-eval` for everyone, and a pasted snippet would become an account takeover path.
- The channel, network and message context menus. This covers the nick menu only.
- Submenus or nested groups in the context menu.
- A package or module API for registering entries. The format leaves room for one (goal 6). The theme module API (PR 87) is a long-running draft, and its v1 rules out sending IRC lines from client modules.
- Admin-defined entries pushed to all users.

## Anti-goals

- Changing the existing built-in items. `!u <nick>`, Slap, Tracker Profile, the group header and the mode, kick and ignore items stay exactly as they are, and so does the enhanced context menu setting that gates some of them.
- A value typed into an "ask" prompt, or a nick, producing an extra IRC line. Substituted values must never add a line break.
- Opening a non-http(s) URL (`javascript:`, `data:`) from an entry.

## Approaches considered

1. **Command templates only (HexChat style).** A label, networks, and input lines with placeholders. This covers the original request and touches no security boundary. It can't open URLs, copy text, ask for input or show conditionally.
2. **User-built actions with typed steps and conditions. Picked.** Same base as 1. Each step has a kind (send, open URL, copy, ask), and an entry has conditions. This covers most of what custom code would do, without eval.
3. **Templates plus a code API for packages.** Users get 1, and admin-installed packages register entries in JS. It depends on the module API in PR 87, which won't merge for a long time, and it doesn't give users anything beyond 1.

The maintainer chose 2 ("user built actions are my thinking"). JS in settings was ruled out because of the CSP.

## Decisions made with the maintainer

- Nick menu only.
- Defined centrally in Settings, on a page of its own and not under Appearance, with per-network scoping on each entry.
- User-built actions, not code.
- Built-in items are left as they are.

## Design

### Where it lives

- New Settings page **Nick menu**, path `nick-menu`, in the "Behaviour" group in `client/js/helpers/settingsPages.ts`, with a menu icon in settings.css. Add a `settingsIndex` row so search finds it ("nick menu", words: "right click context actions alias user menu").
- New setting `nickMenuActions` in `client/js/settings.ts`, a JSON string with default `""`, in the same style as `networkStyles`. Parse and serialize helpers live in a new `client/js/nickMenuActions.ts`, which drops bad entries instead of throwing.
- *Our call:* `sync: "always"`, like `highlights`. These are account behaviour, not device appearance, and a user who sets up staff actions on desktop expects them on their phone. The server never runs them.
- *Our call:* the server validates the setting in `setting:set` like `networkStyles` (`shared/customStyles.ts`, `server/server.ts` near line 1434). It accepts `""` or JSON with `v` and an `actions` array, and caps the total length at 64 KiB in a shared `isValidNickMenuActions` that the client also calls. Every other synced free-text setting is capped the same way, and `sync: "always"` broadcasts this one even with sync off. The editor shows an error and keeps the unsaved edit when a save would go over the cap. Last write wins between devices.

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

### Shipping order

1. **Send entries.** Data format v1 (full shape, so later layers add no migration), server validation, the origin-buffer fix, `send` steps, placeholders, network scoping, menu block, Settings page with list, editor and preview. This ships the original request.
2. **`ask`, `url` and `copy` steps, conditions (`when`), and the confirm toggle.** A prompt dialog component (one text field) next to `ConfirmDialog.vue`.
3. **Import and export.** Export selected entries as JSON text to share with other users, and import with network uuids cleared (import asks which networks to apply them to).

Each layer is its own PR.

## Testing

- Unit (mocha, `test/client/`): parse and serialize round-trip, dropping bad entries, keeping unknown keys, placeholder expansion including the line-break stripping and brace escapes, URL scheme check, entry filtering by network, buffer type, channel glob and mode rank.
- Unit for `generateUserContextMenu`: block position, absent block when nothing matches, built-ins unchanged with and without enhanced mode, `when.user` for bridged and IRC users.
- Origin buffer: a nick in Mentions or in a non-active buffer resolves to its own network and channel.
- Server: `setting:set` rejects malformed or oversized `nickMenuActions`.
- A manual pass on the soju test bed with two networks to check scoping, `/msg` to another channel and `/quote`.

## Left to the builder

- Component structure of the Settings page and editor, and the icon.
- Id generation.
- Whether the prompt dialog is a new component or a generalised `ConfirmDialog`.
- Exact wording of labels and empty states, within the terse UI rules.
