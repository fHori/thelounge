# User actions, layer 1 (send entries) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users define nick right-click menu entries in Settings → User actions that send one or more input lines with `{nick}` and friends filled in, scoped per network.

**Architecture:**
- One synced setting, `userActions`, holds versioned JSON. It is validated by a shared function that both the server (`setting:set`) and the client use.
- A pure client module parses the setting, picks the entries for a network, and expands templates into socket `input` emits.
- `generateUserContextMenu` adds a block for them. The menu acts on the clicked nick's own network and channel instead of always the active one.
- A new Settings page lists and edits the entries, with a preview.

**Tech Stack:** Vue 3 + Vuex client, Node server, TypeScript, Vitest (jsdom for `test/client/**`), chai or vitest `expect`.

**Spec:** `docs/superpowers/specs/2026-12-20-nick-menu-actions-design.md` (layer 1 of "Shipping order").

## Global Constraints

- Work only in `/root/workspace/thelounge-nick-menu` on branch `feat/nick-menu-actions`. Never commit in `/root/workspace/thelounge`.
- Builds and browser runs go through `flock /root/workspace/scratch/perfbench/.heavy.lock`. Never start a long-lived server inside the flock.
- Setting name `userActions`, default `""`, `sync: "always"`.
- Data format: `{"v": 1, "actions": [...]}`. Each action is `{id, label, networks: string[] (uuids, empty = all), when?, confirm?, steps: [...]}`. A step is `{"kind": "send", "to": string, "text": string}`. Other kinds and keys are kept and never dropped.
- Size cap: the whole setting string must be at most `64 * 1024` characters.
- Placeholders: `{nick}`, `{tracker}`, `{channel}`, `{me}`, `{network}`. An unknown `{word}` is left as typed, and `{{` / `}}` give literal braces.
- Substituted values have `\r`, `\n` and `\0` removed. Templates split into lines before substitution, and blank lines are skipped.
- `to` empty: the line is sent as typed in the origin buffer. `to` set: the line becomes `/msg <to> <line>`.
- Page: name "User actions", path `user-actions`, group "Behaviour", icon class `icon-user-actions`.
- Built-in nick menu items (group header, `!u`, Slap, Tracker Profile, Direct messages, User information, Ignore, mode and kick items) keep their labels, order and gating.
- UI copy: short labels, help only where needed, nothing under 12px. No upstream refs or `@mentions` in commits. No attribution lines.

## Review Focus

1. **A nick containing braces.** IRC nicks may contain `{}` (e.g. `{Bot}`). Substitution runs once, so a nick of `{me}` must come out literally. Tested in Task 2.
2. **Settings saved by an older client, or with an unknown step kind.** Unknown kinds and keys survive a parse → serialize round-trip, and unknown kinds are not run. Tested in Task 2.
3. **A network that was removed.** An entry scoped only to removed uuids shows on no network. The page shows "Removed network" and keeps the uuid. Tested in Tasks 2 and 5.
4. **Right-click in the Mentions panel or a non-active buffer.** Lines go to the nick's own network and channel. Tested in Task 4.
5. **A menu opened in a lobby (`{channel}` empty) or with an entry whose label is blank.** No crash. The label falls back to the first send line, cut to 40 characters. Tested in Tasks 2 and 4.

---

### Task 1: Shared validator and server check

**Files:**
- Create: `shared/userActions.ts`
- Modify: `server/server.ts:1432-1437` (the `userStyles`/`networkStyles` check in `setting:set`)
- Test: `test/shared/userActions.ts`

**Interfaces:**
- Produces:
  - `export const userActionLimits = {total: 64 * 1024}`
  - `export function isValidUserActions(value: unknown): value is string`, true for `""`, or for a string of at most `total` characters that parses as an object with `v` a number and `actions` an array.
  - `export type UserActionStep = {kind: string; [key: string]: unknown}`
  - `export type UserAction = {id: string; label: string; networks: string[]; when?: Record<string, unknown>; confirm?: boolean; steps: UserActionStep[]; [key: string]: unknown}`
  - `export type UserActionsData = {v: number; actions: UserAction[]; [key: string]: unknown}`

- [ ] **Step 1: Write the failing test** in `test/shared/userActions.ts` (chai `expect`, same layout as `test/shared/customStyles.ts`):
  - `accepts "" and a minimal document`: `isValidUserActions("")` and `isValidUserActions('{"v":1,"actions":[]}')` are true.
  - `rejects non-strings, bad JSON and wrong shapes`: false for `undefined`, `null`, `42`, `{}`, `"{"`, `'{"v":1}'`, `'{"actions":[]}'`, `'[]'`, `'{"v":"1","actions":[]}'`.
  - `enforces the size cap`: a valid document padded with a long label to exactly `userActionLimits.total` characters is true, and one more character is false.
- [ ] **Step 2:** Run `npx vitest run test/shared/userActions.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `shared/userActions.ts` per Interfaces. Check the length before calling `JSON.parse`.
- [ ] **Step 4:** In `server/server.ts`, import `isValidUserActions` from `../shared/userActions.js` and add `(newSetting.name === "userActions" && !isValidUserActions(newSetting.value))` to the existing `userStyles`/`networkStyles` condition.
- [ ] **Step 5:** Run `npx vitest run test/shared/userActions.ts` (expected: PASS) and `npx tsc -p server --noEmit && npx tsc -p shared --noEmit` (expected: no output).
- [ ] **Step 6: Commit**

```bash
git add shared/userActions.ts server/server.ts test/shared/userActions.ts
git commit -m "User actions: validate the setting on the server"
```

### Task 2: Client model: parse, serialize, filter, expand

**Files:**
- Create: `client/js/userActions.ts`
- Modify: `client/js/settings.ts` (add the setting next to `networkStyles`)
- Test: `test/client/js/userActionsTest.ts`

**Interfaces:**
- Consumes: the types and `isValidUserActions` from Task 1.
- Produces:
  - `export function parseUserActions(value: unknown): UserActionsData`. Returns `{v: 1, actions: []}` for `""`, invalid or unparseable input. It drops actions without a string `id` or an array `steps`, drops steps without a string `kind`, defaults a missing `label` to `""` and `networks` to `[]`, and keeps every other key as is.
  - `export function serializeUserActions(data: UserActionsData): string`. Returns `""` when `actions` is empty, otherwise `JSON.stringify(data)`.
  - `export function newActionId(): string`. Returns 8 random base36 characters.
  - `export function actionsForNetwork(data: UserActionsData, networkUuid: string): UserAction[]`. In order, the actions whose `networks` is empty or includes the uuid.
  - `export type ActionContext = {nick: string; tracker: string | null; channel: string; me: string; network: string}`
  - `export function expandTemplate(template: string, ctx: ActionContext): string`. Does single-pass substitution, so `{{`→`{`, `}}`→`}`, the five known names get their values with `\r\n\0` removed, and anything else is left as typed.
  - `export function sendLines(action: UserAction, ctx: ActionContext): string[]`. For each `send` step, in order: split `text` on `\n`, trim each line's trailing `\r`, skip lines that are blank after trimming, expand each line, and prefix `/msg <expanded to> ` when `to.trim()` is non-empty. Other step kinds are skipped.
  - `export function actionLabel(action: UserAction, ctx: ActionContext): string`. The expanded `label` if it's non-blank after trimming. Otherwise the first line `sendLines` would produce, cut to 40 characters. Otherwise `"Untitled action"`.

- [ ] **Step 1: Write the failing tests** in `test/client/js/userActionsTest.ts` (vitest, `// @vitest-environment jsdom`). Use `ctx = {nick: "Hori", tracker: null, channel: "#staff", me: "BareMetal", network: "TrackerNet"}`.
  - parse: `""` → `{v:1, actions:[]}`, bad JSON → same, and an action with no `steps` is dropped.
  - Round trip keeps unknown keys: `{v:1, extra:1, actions:[{id:"a", label:"x", networks:[], steps:[{kind:"script", code:"x"}], when:{in:"channel"}}]}` → serialize(parse(...)) deep-equals the input.
  - serialize of empty `actions` is `""`.
  - `actionsForNetwork`: with actions scoped `[]`, `["n1"]` and `["gone"]`, `"n1"` returns the first two in order, and `"n2"` returns only the first.
  - `expandTemplate("!report {nick} in {channel} by {me} on {network}{tracker}", ctx)` → `"!report Hori in #staff by BareMetal on TrackerNet"`.
  - Braces: `expandTemplate("{{nick}} {unknown}", ctx)` → `"{nick} {unknown}"`.
  - A nick of `{me}` is literal: with `nick: "{me}"`, `expandTemplate("x {nick}", …)` → `"x {me}"`.
  - Line breaks stripped: with `nick: "a\r\nQUIT\0"`, `expandTemplate("{nick}", …)` → `"aQUIT"`.
  - `sendLines` for steps `[{kind:"send", to:"", text:"!report {nick}\n\n/quote PRIVMSG ChanServ :INFO {nick}"}, {kind:"send", to:"#staff", text:"{nick} reported by {me} in {channel}"}, {kind:"url", url:"x"}]` → `["!report Hori", "/quote PRIVMSG ChanServ :INFO Hori", "/msg #staff Hori reported by BareMetal in #staff"]`.
  - Lobby: with `channel: ""`, `expandTemplate("in {channel}.", …)` → `"in ."`.
  - `actionLabel`: a blank label with `text: "!report {nick} " + "x".repeat(60)` gives a 40-character string starting with `"!report Hori"`. A label of `"Report {nick}"` gives `"Report Hori"`. No send steps and a blank label give `"Untitled action"`.
- [ ] **Step 2:** Run `npx vitest run test/client/js/userActionsTest.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `client/js/userActions.ts` per Interfaces. `parseUserActions` returns the empty document whenever `isValidUserActions` is false. `expandTemplate` uses one regex pass: `/\{\{|\}\}|\{(\w+)\}/g`.
- [ ] **Step 4:** Add `userActions: {default: "", sync: "always"}` to `client/js/settings.ts`, after `networkStyles`, with a one-line comment: `// Nick menu entries, JSON (see userActions.ts)`.
- [ ] **Step 5:** Run `npx vitest run test/client/js/userActionsTest.ts test/client/js/storeSettingsTest.ts`. Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add client/js/userActions.ts client/js/settings.ts test/client/js/userActionsTest.ts
git commit -m "User actions: parse, filter and expand entries"
```

### Task 3: Origin buffer for the nick menu

**Files:**
- Modify: `client/components/ContextMenu.vue:229-247` (`openUserContextMenu`)
- Modify: `client/components/Mentions.vue:28` (`<Username>`)
- Create: `client/js/helpers/userMenuOrigin.ts`
- Test: `test/client/js/userMenuOriginTest.ts`

**Interfaces:**
- Produces: `export function userMenuOrigin(store: TypedStore, data: {network?: ClientNetwork; channel?: ClientChan}): {network: ClientNetwork; channel: ClientChan} | null`. Returns the event's network and channel when both are given. Otherwise returns the active buffer's (`store.state.activeChannel`), or `null` if there is none.

- [ ] **Step 1: Write the failing test** in `test/client/js/userMenuOriginTest.ts` (socket mocked as in `bouncerContextMenuTest.ts`):
  - `uses the clicked nick's own network and channel`: with `activeChannel` set to net A / #a and data carrying net B / #b, the result is net B / #b.
  - `falls back to the active buffer`: data without network or channel gives net A / #a.
  - `returns null with no active buffer and no origin`.
- [ ] **Step 2:** Run `npx vitest run test/client/js/userMenuOriginTest.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `userMenuOrigin`. In `ContextMenu.vue`, widen `openUserContextMenu`'s `data` type with `network?: ClientNetwork; channel?: ClientChan`. Replace the `store.state.activeChannel!` destructure with `userMenuOrigin(store, data)`, and return without opening when it's `null`. The rest of the function uses the returned network and channel. That changes which buffer the built-in items act on in Mentions; their labels and gating don't change.
- [ ] **Step 4:** In `Mentions.vue`, pass `:network="message.channel?.network" :channel="message.channel?.channel"` to that `<Username>`.
- [ ] **Step 5:** Run `npx vitest run test/client/js/userMenuOriginTest.ts` (expected: PASS) and `npx vue-tsc -p client --noEmit` (expected: no output).
- [ ] **Step 6: Commit**

```bash
git add client/js/helpers/userMenuOrigin.ts client/components/ContextMenu.vue client/components/Mentions.vue test/client/js/userMenuOriginTest.ts
git commit -m "Nick menu: act on the clicked nick's own channel and network"
```

### Task 4: User actions in the nick menu

**Files:**
- Modify: `client/js/helpers/contextMenu.ts` (`generateUserContextMenu`, the `items` array)
- Test: `test/client/js/userActionsMenuTest.ts`

**Interfaces:**
- Consumes: `parseUserActions`, `actionsForNetwork`, `sendLines`, `actionLabel` and `ActionContext` from Task 2.
- Produces: an `ActionContext` built from the menu's own arguments: `nick: user.nick`, `tracker: user.tracker ?? null`, `channel: channel.type === ChanType.LOBBY ? "" : channel.name`, `me: network.nick`, `network: network.name`.

- [ ] **Step 1: Write the failing tests** in `test/client/js/userActionsMenuTest.ts`. Mock the socket and keep a handle on `emit`. Set `store.state.settings.userActions` to a document with two actions: "Report {nick}" scoped `[]` with two send lines, and "Only B" scoped `["net-b"]`. Call `generateUserContextMenu(store, channel, network, {nick: "Hori", modes: []})` for a channel `#staff` (id 5) on `net-a`.
  - `adds matching entries between Direct messages and User information`: in the labels, `"Report Hori"` comes after `"Direct messages"` and before `"User information"`, with a divider directly before and after it. `"Only B"` is absent.
  - `keeps the built-in labels and order`: with `userActions` `""`, the labels equal a snapshot taken from today's function for the same input, with no extra dividers.
  - `runs the send lines in the origin buffer`: calling the item's `action()` emits `("input", {target: 5, text: "!report Hori"})` then `("input", {target: 5, text: "/msg #staff …"})` in order.
  - `works in a lobby`: for a lobby channel, the action runs and `{channel}` expands to `""`.
  - Items use class `action-custom`.
- [ ] **Step 2:** Run `npx vitest run test/client/js/userActionsMenuTest.ts`. Expected: FAIL on the first three.
- [ ] **Step 3:** In `generateUserContextMenu`, build the block from `actionsForNetwork(parseUserActions(store.state.settings.userActions), network.uuid)`. Each item is `{label: actionLabel(a, ctx), type: "item", class: "action-custom", action() { for (const text of sendLines(a, ctx)) socket.emit("input", {target: channel.id, text}); }}`. Insert `[{type: "divider"}, ...block]` after `...additionalContextMenuEntrys()`, only when `block.length > 0`. The existing divider before "User information" closes the block.
- [ ] **Step 4:** Run `npx vitest run test/client/js/userActionsMenuTest.ts test/client/js/bouncerContextMenuTest.ts test/client/js/bridgedUsersTest.ts`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add client/js/helpers/contextMenu.ts test/client/js/userActionsMenuTest.ts
git commit -m "Nick menu: show user actions"
```

### Task 5: Settings → User actions page

**Files:**
- Create: `client/components/Settings/UserActions.vue`
- Modify: `client/js/helpers/settingsPages.ts` (pages list and `settingsIndex`), `client/js/router.ts` (route next to Highlights), `client/css/settings.css` (icon next to `.icon-highlights`)
- Test: `test/client/js/settingsPagesTest.ts`, `test/client/js/userActionsTest.ts`

**Interfaces:**
- Consumes: `parseUserActions`, `serializeUserActions`, `newActionId`, `sendLines`, `actionLabel` and `isValidUserActions` (from Tasks 1 and 2).
- Produces: `export function networkSummary(action: UserAction, networks: {uuid: string; name: string}[]): string` in `client/js/userActions.ts`. Returns `"All networks"` for empty `networks`. Otherwise it joins names with `", "`, using `"Removed network"` for unknown uuids.

- [ ] **Step 1: Write the failing tests.**
  - In `settingsPagesTest.ts`, add `"User actions"` after `"Notifications"` to every expected page list, including public mode, since the page is local-only there.
  - `searchSettings("alias")` returns an entry with `page: "user-actions"`.
  - In `userActionsTest.ts`: `networkSummary` gives `"All networks"`, `"A, B"` and `"A, Removed network"` for those three cases.
- [ ] **Step 2:** Run `npx vitest run test/client/js/settingsPagesTest.ts test/client/js/userActionsTest.ts`. Expected: FAIL.
- [ ] **Step 3:** Add the page `{name: "User actions", path: "user-actions", group: "Behaviour", icon: "user-actions"}` after Notifications. Add the index row `{label: "User actions", page: "user-actions", setting: "userActions", words: "nick menu right click context alias script"}`. Add a lazy route `name: "User actions", path: "user-actions"`. Add `.settings-nav .icon-user-actions::before { content: "\f0e7"; /* bolt */ }`.
- [ ] **Step 4:** Implement `networkSummary`, then run the Step 2 command. Expected: PASS.
- [ ] **Step 5: Build `UserActions.vue`.** Use `SettingCard` and the existing row classes.
  - **List (`data-setting="userActions"`):** each row shows `actionLabel` with `ctx.nick = "nick"`, then `networkSummary`, and Edit, Duplicate and Delete buttons. Delete asks through `eventbus.emit("confirm-dialog", …)` the way `useCloseChannel` does. Rows reorder with `Draggable.vue`. An empty list shows one line: "No actions yet".
  - **Add / Edit:** opens an inline editor on a copy of the action. It has a label field, an "All networks" toggle and a checklist of `store.state.networks` by name, and steps. Each `send` step has "To" (placeholder "this channel") and a monospace textarea "Lines". Steps can be added and removed. A step of another kind shows the read-only row "Unsupported step" and is kept.
  - **Preview:** below the editor, a "Nick" input (default: the active network's nick) and the list of lines `sendLines` would send, computed for the active buffer.
  - **Save:** serialize, check with `isValidUserActions`, and on failure show "Too large to save" and keep the editor open. Otherwise `store.dispatch("settings/update", {name: "userActions", value, sync: true})`. Cancel discards the copy.
  - **Newer data:** if the parsed `v > 1`, show the list read-only with "Made by a newer version".
- [ ] **Step 6:** Run `npx vue-tsc -p client --noEmit && npx eslint client/components/Settings/UserActions.vue client/js && npx prettier --list-different "client/**/*.*"`. Expected: no output.
- [ ] **Step 7: Commit**

```bash
git add client/components/Settings/UserActions.vue client/js/helpers/settingsPages.ts client/js/router.ts client/css/settings.css client/js/userActions.ts test/client/js/settingsPagesTest.ts test/client/js/userActionsTest.ts
git commit -m "Settings: User actions page"
```

### Task 6: Full checks and a manual pass

**Files:** none new.

- [ ] **Step 1:** Run `flock /root/workspace/scratch/perfbench/.heavy.lock yarn test`. Expected: lint, types and vitest all pass.
- [ ] **Step 2:** Run `flock /root/workspace/scratch/perfbench/.heavy.lock yarn build`, then test on the soju test bed (`/root/workspace/soju-test`, local build mounted via `compose.override.yaml`, Lounge on :9500). Start the server outside the flock.
  1. Add "Report {nick}" scoped to one network, with lines `!report {nick}`, `to: #staff` → `{nick} reported`, and `/quote PRIVMSG ChanServ :INFO {nick}`.
  2. Right-click a nick in the user list and on a message. Check that the three lines arrive in the right places on that network only, and that the entry doesn't show on the other network.
  3. Right-click a nick in Mentions while a buffer on the other network is open. Check that the lines go to the mention's own network.
  4. Reload on a second browser profile. Check that the entry is there (synced).
- [ ] **Step 3:** Capture a screenshot of the Settings page and the open menu into `/root/workspace/screenshots/user-actions-layer-1/`, for the preview handed to BareMetal.
