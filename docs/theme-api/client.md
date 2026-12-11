# Client API v1

::: warning Open draft
The Theme Module API is a draft: what's under **Available now** works in Horizon Lounge today and may still change before v1 is final; **Planned** is the design for what comes next.
:::

A theme package can ship a browser ES module (`"client": "client.js"` in its `thelounge` field, listed in `files`). Core loads it while the theme is selected; switching to another theme reloads the page. Any other package can ship one too, loaded for everyone.

::: tip Safe mode
Appending `?nomodules` to the Horizon Lounge URL skips all client modules while keeping theme CSS active.
:::

## Available now

### Entry

The module's default export is called once with the API:

```js
// client.js
export default function setup(api) {
  if (api.version !== 1) {
    return;
  }

  api.slots.register("footer.start", MyComponent);
}
```

### `api`

| Member                                                         | What it is                                                                                                                                                                                                                                          |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                                      | `1`                                                                                                                                                                                                                                                 |
| `vue`                                                          | `h`, `computed`, `ref`, `reactive`, `watch`, `defineComponent`, `onMounted`, `onBeforeUnmount`. Components use `setup()` and render functions: there is no template compiler, and the options API is off                                            |
| `store`                                                        | The app's store (`store.state.networks`, `activeChannel`, `settings`, `serverConfiguration`…). Read it; change things through `actions`                                                                                                             |
| `feature(name)`                                                | Whether an optional feature is on (see `shared/features.ts`)                                                                                                                                                                                        |
| `actions`                                                      | `switchToChannel(channel)`, `navigate(name, params?)`, `browseChannels(network)`, `backToConversation()`, `toggleUserlist()`, `toggleProfilePanel()`, `openQuickSwitcher()`, `openConversation(network, nick, text?)`, `sendMessage(channel, text)` |
| `slots.register(name, component)`                              | Adds a component to a slot, below                                                                                                                                                                                                                   |
| `hooks.register(name, fn)`                                     | Takes over a core decision, below                                                                                                                                                                                                                   |
| `profiles.get(channelId, nick, refresh?)`                      | Who someone is, from a WHOIS core sends quietly: a reactive `{loading, profile}`, asked again after five minutes or with `refresh`                                                                                                                  |
| `components.ProfileCard`                                       | Core's profile card (props `network`, `channel`, `nick`), as in the profile panel. Its default slot goes at the bottom. It sets `--profile-color` from the avatar (see the [CSS contract](./css.md))                                                |
| `storage.get(key)`, `storage.set(key, value)`, `storage.all()` | The package's own per-user store, below                                                                                                                                                                                                             |
| `networks.favicon(network)`                                    | A promise of the network's site icon as a `data:` URL, or `null`, below                                                                                                                                                                             |
| `networkPages.register(id, label, component)`                  | Adds a page under **Extensions** in a network's settings, below                                                                                                                                                                                     |
| `rpc(method, args?)`, `onPush(event, fn)`                      | Calls to the package's server methods and messages from them, for packages with the [server API](./server.md)                                                                                                                                       |
| `onInit(fn)`                                                   | Runs after authentication, including the current connection if registered late. Returns an unsubscribe function.                                                                                                                                    |
| `socketConnected()`                                            | Whether the browser is connected                                                                                                                                                                                                                    |

`openConversation` opens the conversation with `nick`, starting it if needed, and sends `text` if given. `sendMessage` sends as if typed into the channel's input.

### Read-only UI state

`api.view` exposes reactive getters. Read them inside a Vue computed or render function.

- `networks` contains frozen summaries with `uuid`, `name`, `nick`, `connected`, `mentions` and `channels`.
- `active` contains `{networkId, channel}` or `null`. Channel summaries contain `id`, `name`, `type`, `unread`, `mentions` and `muted`.
- `lastNetworkId`, `connected` and `appearance` expose the last conversation's network, authenticated connection state, and selected appearance preferences (`theme`, `compactSidebar`, `coloredNicks`, and `statusStyle`).
- `actions.openChannel(id)` works with a view's channel ID. `networks.favicon()` accepts any object carrying a network UUID.

The Lounge package ships type-only declarations for `ThemeView`, `ThemeNetwork`, and `ThemeChannel` under `thelounge/shared/types/theme-view`. The raw `store` is available to existing consumers as a compatibility API.

### Storage

`api.storage` keeps small JSON values for the user, saved on the server and sent to each of their browsers; `get` and `all` are reactive. `set(key, null)` removes a key. Keys are up to 100 letters, digits or `. : _ -`; a package gets 200 keys, 256 KB per value and 1 MB in all. `await storage.set(key, value)` returns `{ok: true}` when the server accepted the update and scheduled persistence. It returns `{ok: false, error: "invalid-or-over-quota"}` for invalid or oversized values and `{ok: false, error: "unavailable"}` when acceptance cannot be confirmed. Reactive storage reflects updates broadcast by the server. Values go through JSON, so only plain data is kept.

### Network icons

`api.networks.favicon(network)` asks the server for the icon of the network's website: the parent domain first (`irc.libera.chat` → `libera.chat`), then the host. The server limits redirects, response size, lookup duration and concurrent requests, and caches successful lookups for a day. Hosts that are IPs or single names give `null`. Treat a null result as a missing or temporarily unavailable icon. The server caches lookup results.

### Network pages

`api.networkPages.register(id, label, component)` adds `label` under **Extensions** when editing a network (not when connecting a new one). `id` is lowercase letters, digits and `-`. The component gets the `network` prop and saves on its own: the form's Save button is hidden on these pages.

### Slots

| Slot                | Where                                      | Props                |
| ------------------- | ------------------------------------------ | -------------------- |
| `sidebar.rail.end`  | After the network list                     |                      |
| `network.header`    | For each network, after its lobby          | `network`            |
| `footer.start`      | Start of the sidebar footer                |                      |
| `chat.header.title` | After a conversation's title               | `network`, `channel` |
| `chat.overlay`      | Inside the open conversation, for popovers | `network`, `channel` |
| `settings.top`      | Top of the settings window                 |                      |
| `help.top`          | Top of the help window                     |                      |
| `connect.top`       | Top of the Connect and Edit network window | `network` (editing)  |

`chat.overlay` renders inside the conversation's view, so theme rules under `#chat` and avatars keyed to the channel apply to what it shows. Position it with `position: fixed`. Unknown slot names are ignored with a warning.

### Hooks

| Hook              | Called on                                             | Gets                                             | Return                                                                                                |
| ----------------- | ----------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `nick.click`      | A left-click on a name (right-click is the menu)      | `{event, element, nick, user, network, channel}` | `true` to stop the user menu                                                                          |
| `tracker.profile` | A nick's tracker profile when core has no link for it | `{network, channel, nick, tracker}`              | A function returning a promise of the https address (or `null`); throw an `Error` to show its message |

`network` and `channel` are the open conversation's when the name isn't in one (the member list). A hook that throws is logged and skipped.

`tracker.profile` is asked whenever a "Tracker Profile" entry could be shown, so it answers at once; the function it returns runs only on a click, in a tab core has already opened. `tracker` is set for users bridged from that tracker's shoutbox.

### Coexistence and cleanup

Slots and hooks run in package-name order, with registration order breaking ties within a package. The first `nick.click` handler returning `true` wins, and the first `tracker.profile` handler returning a function. Network pages are ordered by package and page ID. The first registration of a page ID within a package owns it until disposed. Valid registrations return an idempotent disposer. Theme switches still reload the page when leaving a theme with a browser module.

### Private images

`await api.privateAssets.get("icons/my-network.png")` returns a raster image as a Blob or `null`. It requests a short-lived ticket for the current user and sends it in an Authorization header. To render an image under the Lounge CSP, read the Blob as a data URL with `FileReader.readAsDataURL()`. Keep private image data in memory.

### Errors

A slot component that throws is removed for the session; the rest of the page carries on. A module that fails to load is logged and skipped.

## Planned

### Entry contract

```ts
// dist/client.mjs
export const apiVersion = "^1.0.0"; // optional pre-check

export function activate(api: ModuleClientAPI): void | Promise<void> {
  // Register slots, hooks, settings, and RPC listeners
}

export function deactivate(): void {
  // Optional cleanup (registered disposables are cleaned up automatically)
}
```

Because browsers cache ES modules by URL, `activate` must be idempotent and keep all mutable state inside its closure so switching away and back works cleanly.

### `api` surface

```ts
interface ModuleClientAPI {
  readonly version: string; // e.g. "1.0.0"
  readonly package: {name: string; version: string};
  has(feature: string): boolean; // e.g. "slot:message.avatar", "hook:message.groupWith"
  readonly vue: typeof import("vue"); // shared runtime Vue instance
  slots: SlotRegistry;
  hooks: HookRegistry;
  store: ReadonlyStoreAccess;
  rpc?: ClientRpc; // present when "rpc" capability declared
  storage?: ClientStorage; // present when "storage" capability declared
  assets?: ClientAssets; // present when "assets" capability declared
  settings: ModuleSettings;
  css: ModuleCss;
  ui: {
    contextMenu(event: MouseEvent, items: ModuleMenuItem[]): void;
    notify(text: string): void;
  };
  log: {error; warn; info; debug};
  onDeactivate(fn: () => void): void;
}
```

Core runs the runtime-only build of Vue (no runtime template compiler under CSP), so client modules author render functions via `api.vue` (`h`, `defineComponent`, `ref`, `computed`) or precompile `.vue` SFCs against `thelounge-module-types/vue-shim`.

### Slots

Slots inject Vue components into core UI points without replacing entire components. Every slot site is guarded reactively (`v-if`), creating zero component instances when no module registers that slot.

| Slot                   | Location                                 | Key props                                           |
| ---------------------- | ---------------------------------------- | --------------------------------------------------- |
| `message.avatar`       | Before message timestamp                 | `message`, `network`, `channel`, `isPreviousSource` |
| `message.header`       | Above message body                       | `message`, `network`, `channel`, `isPreviousSource` |
| `message.actions`      | Inside message hover actions             | `message`, `network`, `channel`                     |
| `userlist.groupHeader` | Start of each user-list group            | `groupKey`, `label`, `count`, `channel`             |
| `userlist.userPrefix`  | Before each nick in user list            | `user`, `channel`                                   |
| `network.icon`         | Beside network name in sidebar           | `network`                                           |
| `sidebar.rail`         | Vertical rail at left of sidebar         | `networks`, `activeNetwork`                         |
| `chat.headerActions`   | Before mentions button in chat header    | `network`, `channel`                                |
| `app.overlay`          | Top-level mount point for popovers/cards | `{}`                                                |
| `settings.appearance`  | Under Theme picker in Appearance         | `{}`                                                |

All slot props are read-only proxies.

### Hooks

Hooks let a module customize specific core decisions synchronously:

| Hook                | Purpose                                                      | Return contract                                     |
| ------------------- | ------------------------------------------------------------ | --------------------------------------------------- |
| `message.groupWith` | Override consecutive message grouping (e.g. 7-minute window) | `boolean` to force, or `undefined` for core default |
| `contextMenu.user`  | Append actions to the user context menu                      | `ModuleMenuItem[]` (`label`, `class`, `action`)     |
| `userlist.group`    | Customize member-list grouping when not searching            | Array of `{ key, label, users }` or `undefined`     |
| `message.classes`   | Add prefixed CSS classes to message rows                     | `string[]` (must use module prefix)                 |

### Store, RPC, settings & CSS

- **Read-only store (`api.store`)**: Exposes read-only reactive state (`networks`, `activeChannel`, `isConnected`, `serverConfiguration`, `settings`), helpers (`findNetwork`, `findChannel`, `watch`), and `openChannel(id)` for navigation.
- **Client RPC & assets (`api.rpc`, `api.assets`)**: Scoped automatically to the module's package. `api.rpc` rejects immediately with `code: "offline"` when disconnected. (`api.storage` is available now, above.)
- **Settings (`api.settings`)**: Register `boolean`, `select`, or `text` options stored under `m:<pkg>:<key>` that render automatically under **Settings → Appearance** and sync across devices.
- **CSS helpers (`api.css`)**: Toggle package-prefixed body classes (`setBodyClass`) and `:root` custom properties (`setRootVar`), automatically reverted on deactivation.

### Error isolation & performance

- Each slot component renders inside its own Vue error boundary (`onErrorCaptured`); `3` render errors disable that slot registration for the session.
- Hook exceptions fall back to core defaults and disable the hook after `5` errors.
- Reaching `20` module errors in `60s` deactivates the module and offers a **Disable theme module** toggle.
- Target budgets: keep client bundles under `150 KiB` gzipped, `activate()` under `50 ms`, and `message.groupWith` under `5 µs` per call.
