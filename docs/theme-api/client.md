# Client API

A theme package can ship a browser ES module (`"client": "client.js"` in its `thelounge` field, listed in `files`). Core loads it while the theme is selected; switching to another theme reloads the page. Any other package can ship one too, loaded for everyone.

The loading screen stays up until the module has run, for two seconds at most, so register your slots right away: what is added later moves the page. Core remembers the theme's options and module in the browser and starts loading them before the first paint on the next visit.

::: tip Safe mode
Appending `?nomodules` to the Horizon Lounge URL skips all client modules while keeping theme CSS active.
:::

## Entry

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

Check `api.has("slot:chat.overlay")` or `api.has("hook:nick.open")` before relying on a slot or hook added after the first release.

## `api`

| Member                                        | What it is                                                                                                                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                     | `1`                                                                                                                                                                                                      |
| `has(name)`                                   | Whether this Lounge has a slot (`slot:…`), hook (`hook:…`) or `storage.ready`                                                                                                                            |
| `vue`                                         | `h`, `computed`, `ref`, `reactive`, `watch`, `defineComponent`, `onMounted`, `onBeforeUnmount`. Components use `setup()` and render functions: there is no template compiler, and the options API is off |
| `view`                                        | Networks, channels and settings, read-only, below                                                                                                                                                        |
| `feature(name)`                               | Whether an [optional feature](./index.md#features) is on                                                                                                                                                 |
| `actions`                                     | Things to do, below                                                                                                                                                                                      |
| `slots.register(name, component)`             | Adds a component to a slot, below                                                                                                                                                                        |
| `hooks.register(name, fn)`                    | Takes part in a core decision, below                                                                                                                                                                     |
| `avatars`                                     | Profile pictures, below                                                                                                                                                                                  |
| `profiles.get(channelId, nick, refresh?)`     | Who someone is, from a WHOIS core sends quietly: a reactive `{loading, profile}`, asked again after five minutes or with `refresh` (at most every ten seconds)                                           |
| `components.ProfileCard`                      | Core's profile card (props `channel`, `nick`). Its default slot goes at the bottom. It sets `--profile-color` from the picture (see the [CSS contract](./css.md))                                        |
| `storage`                                     | The package's own per-user store, below                                                                                                                                                                  |
| `networks.favicon(uuid)`                      | A promise of the network's site icon as a `data:` URL, or `null`, below                                                                                                                                  |
| `networkPages.register(id, label, component)` | Adds a page under **Extensions** in a network's settings, below                                                                                                                                          |
| `privateAssets.get(path)`                     | An image only this user may see, below                                                                                                                                                                   |
| `rpc(method, args?)`, `onPush(event, fn)`     | Calls to the package's server methods and messages from them, for packages with the [server API](./server.md)                                                                                            |
| `onInit(fn)`                                  | Runs on every connection once signed in, also for the current one                                                                                                                                        |
| `socketConnected()`                           | Whether the browser is connected                                                                                                                                                                         |

`onPush`, `onInit` and everything named `register` return a function that undoes them.

## View

`api.view` is live: read it inside a computed or render function to follow changes. Slots, hooks and network pages get the same objects. A network or channel keeps its object until the connection is made again, so keep ids, not objects.

|              |                                                                                                                                                                                                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view`       | `networks`, `active` and `last` (`{network, channel}` or `null`: the open conversation; the open one or the one before), `connected`, `username` (the Lounge account's name, `null` in public mode), `homeOpen` (whether the sidebar shows every network's direct messages), `updateAvailable` (a newer version is out), `appearance`, `network(uuid)`, `channel(id)` |
| Network      | `uuid`, `name`, `nick`, `connected`, `lobby`, `channels` (the lobby first), `mentions`, `trackers`                                                                                                                                                                                                                                                                    |
| Channel      | `id`, `name`, `type`, `topic`, `unread`, `mentions`, `muted`, `memberCount`, `onlineCount`                                                                                                                                                                                                                                                                            |
| `appearance` | `theme`, `compactSidebar`, `coloredNicks`, `statusStyle`                                                                                                                                                                                                                                                                                                              |

TypeScript types are in `thelounge/shared/types/theme-view`.

## Actions

Networks are given by `uuid`, channels by `id`.

| Action                                                                               |                                                                                      |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `openChannel(id)`                                                                    | Shows a channel or conversation                                                      |
| `openConversation(network, nick, text?)`                                             | Opens the conversation with `nick`, starting it if needed, and sends `text` if given |
| `sendMessage(channel, text)`                                                         | Sends as if typed into the channel's input                                           |
| `browseChannels(network)`                                                            | Lists the network's channels                                                         |
| `navigate(name, params?)`                                                            | Opens a page, such as `Connect`, `Appearance`, `Help` or `Discover`                  |
| `backToConversation()`                                                               | Leaves settings, help and the like                                                   |
| `toggleSidebar()`, `toggleUserlist()`, `toggleProfilePanel()`, `openQuickSwitcher()` |                                                                                      |
| `openHome()`                                                                         | Shows every network's direct messages in the sidebar, with the `homeDms` feature     |
| `toggleMentions()`                                                                   | Opens or closes the recent mentions                                                  |

## Profile pictures

A package that has pictures of people gives them to core, which shows them before names, or lets the theme draw them (`drawsAvatars`).

```js
api.avatars.set([{network: uuid, nick: "sable", url: "packages/my-package/x/img/1.png"}]);
```

- `set(entries)` adds or changes pictures; `url: null` removes one. `clear()` removes all of the package's.
- `loading(network, nick, promise)` says you're looking up someone's picture, until the promise settles (ten seconds at most). Their profile card then has `data-picture="loading"`.
- Pictures must be served by this Lounge, from `packages/` or `storage/`. Others are ignored, so that a picture can't make browsers contact another site.
- `url(network, nick)` is someone's picture or `null`. `style(network, nick)` is what a theme that draws pictures puts on an element of its own (see the [CSS contract](./css.md#profile-pictures)).
- When several packages have a picture for someone, the first by package name wins. People no package has a picture for get the avatar they set on IRC, with **Profile metadata** (Settings → Experimental) on. `url`, `style` and what core draws include those, so a theme needs nothing for them. Users can turn pictures off.

## Storage

`api.storage` keeps small JSON values for the user, saved on the server and sent to each of their browsers; `get` and `all` are reactive. The values arrive after the page connects, which can be after the module loads or `onInit` runs: until then `get` has nothing. `await storage.ready` waits for them (check `has("storage.ready")`). `set(key, null)` removes a key. Keys are up to 100 letters, digits or `. : _ -`; a package gets 200 keys, 256 KB per value and 1 MB in all. `await storage.set(key, value)` returns `{ok: true}` when the server accepted the update and scheduled persistence. It returns `{ok: false, error: "invalid-or-over-quota"}` for invalid or oversized values and `{ok: false, error: "unavailable"}` when acceptance cannot be confirmed. Reactive storage reflects updates broadcast by the server. Values go through JSON, so only plain data is kept.

## Network icons

`api.networks.favicon(uuid)` asks the server for the icon of the network's website: the parent domain first (`irc.libera.chat` → `libera.chat`), then the host. Behind a bouncer it's the server the bouncer lists for the network. The server limits redirects, response size, lookup duration and concurrent requests, and caches successful lookups for a day. Hosts that are IPs or single names give `null`. `null` can also mean the icon is unavailable for now; asking again after five minutes tries again. `favicon(uuid, {refresh: true})` asks the site again instead of using a kept answer, for a button.

## Network pages

`api.networkPages.register(id, label, component)` adds `label` under **Extensions** when editing a network (not when connecting a new one). `id` is lowercase letters, digits and `-`. The component gets the `network` prop and saves on its own: the page is outside the network's form, and the form's Save button is hidden on these pages.

## Slots

| Slot                | Where                                      | Props                |
| ------------------- | ------------------------------------------ | -------------------- |
| `sidebar.rail.end`  | After the network list                     |                      |
| `network.header`    | For each network, after its lobby          | `network`            |
| `footer.start`      | Start of the sidebar footer                |                      |
| `chat.header.title` | After a conversation's title               | `network`, `channel` |
| `chat.overlay`      | Inside the open conversation, for popovers | `network`, `channel` |
| `settings.top`      | Top of the settings window                 |                      |
| `settings.trackers` | Bottom of Settings → Trackers              |                      |
| `help.top`          | Top of the help window                     |                      |
| `connect.top`       | Top of the Connect and Edit network window | `network` (editing)  |

`chat.overlay` renders inside the conversation's view, so theme rules under `#chat` apply to what it shows. Position it with `position: fixed`. Unknown slot names are ignored with a warning.

## Hooks

| Hook              | Called on                                             | Gets                                       | Return                                                                                                                                          |
| ----------------- | ----------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `nick.click`      | A left-click on a name (right-click is the menu)      | `{event, element, nick, network, channel}` | `true` to stop the user menu                                                                                                                    |
| `nick.open`       | A name was clicked, whoever handles it                | `{nick, network, channel}`                 |                                                                                                                                                 |
| `profile.refresh` | Refresh was pressed on someone's profile card         | `{nick, network, channel}`                 | A promise, if it takes a while: the button waits for it, ten seconds at most. `false` (or a promise of it): it couldn't, and the button says so |
| `tracker.profile` | A nick's tracker profile when core has no link for it | `{network, channel, nick, tracker}`        | A function returning a promise of the https address (or `null`); throw an `Error` to show its message                                           |

`network` and `channel` are the open conversation's when the name isn't in one (the member list), or `null`. A hook that throws is logged and skipped.

`tracker.profile` is asked whenever a "Tracker Profile" entry could be shown, so it answers at once; the function it returns runs only on a click, in a tab core has already opened. `tracker` is set for users bridged from that tracker's shoutbox.

## Order

Slots and hooks run in package-name order, with registration order breaking ties within a package. The first `nick.click` handler returning `true` wins, and the first `tracker.profile` handler returning a function. Network pages are ordered by package and page ID. The first registration of a page ID within a package owns it until disposed. Theme switches still reload the page when leaving a theme with a browser module.

## Private images

`await api.privateAssets.get("icons/my-network.png")` returns a raster image as a Blob or `null`. It requests a short-lived ticket for the current user and sends it in an Authorization header. To render an image under the Lounge CSP, read the Blob as a data URL with `FileReader.readAsDataURL()`. Keep private image data in memory.

## Errors

A slot component that throws is removed for the session; the rest of the page carries on. A module that fails to load is logged and skipped.
