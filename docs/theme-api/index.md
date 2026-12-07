# Theme Module API

::: warning Open draft — not yet implemented
The Theme Module API is a draft with working theme options and module APIs. Interfaces, capabilities, and slot names may change before v1 ships.
:::

Traditional themes can only ship CSS, and legacy server plugins have no versioned contract. The **Theme Module API** adds an optional, versioned module layer so packages can extend both the server and the browser client while keeping Horizon Lounge core generic.

When no module theme is selected, Horizon Lounge renders the standard UI with zero extra requests or watchers.

## Goals & non-goals

### Goals

- **Versioned contract**: Separate API semver (`^1.0.0`) independent of the Horizon Lounge app version, backed by published TypeScript types.
- **UI extensibility via slots & hooks**: Enough surface to build rich layouts (avatars, message grouping, WHOIS profile cards, server-icon rails, custom settings) without forking core components.
- **Scoped server primitives**: Per-user/global storage, per-user image assets, SSRF-safe HTTP fetch, and scoped RPC with push events.
- **Backwards compatibility**: Existing CSS themes and `onServerStart` plugins continue working unchanged.
- **Error isolation**: A failing slot, hook, or module cannot take down the client or server.

### Non-goals (v1)

- **Untrusted sandboxing**: Packages are installed by the server admin and run with normal process/page trust. Capabilities act as explicit declarations and guardrails rather than a security sandbox.
- **Arbitrary component replacement**: v1 provides named slots and hooks only.
- **Stable access to the internal store**: The current client module receives the app store. Its internal shape may change. Use documented actions for writes.
- **DOM/CSS stability guarantees**: Core DOM markup and CSS classes remain best-effort for CSS themes. Shared tokens and UI classes are documented in [Shared CSS primitives](./primitives.md).

## Package manifest

### Theme fields available now

| Field          | What it does                                                                             |
| -------------- | ---------------------------------------------------------------------------------------- |
| `css`          | The theme's stylesheet                                                                   |
| `themeColor`   | Browser toolbar colour                                                                   |
| `files`        | Other files the theme serves (fonts, extra stylesheets, its client module)               |
| `client`       | Its client module, see [Client API](./client.md)                                         |
| `options`      | Settings under Appearance, in sections by `group` (see [CSS contract](./css.md#options)) |
| `styles`       | Style switches (see [CSS contract](./css.md#style-switches))                             |
| `preview`      | Colours of its tile under Appearance                                                     |
| `customColors` | Which of the user's Accent and Custom colours it supports                                |
| `coreSettings` | Core settings it sets while selected, see below                                          |
| `features`     | Optional features it turns on by default for its users, see below                        |
| `recommends`   | Packages that go well with it, shown under Appearance                                    |

### Core settings

A theme whose layout doesn't work with a core setting can set it with `coreSettings`. While the theme is selected the setting has the theme's value and its row is hidden in Settings (and in its search). The user's own value is kept, saved and synced as usual, and comes back with any theme that doesn't set it.

```json
"coreSettings": {"compactSidebar": false, "showInputNick": false}
```

Themes can set: `compactSidebar`, `showInputNick`, `jumpToEnabled`, `filterDmsEnabled`, `showAllDMs`, `disableMutedUnread`, `enhancedUserListEnabled`, `enhancedContextMenuEnabled`, `coloredNicks`, `statusStyle` (`"dots"` or `"away"`). Values must have the setting's type; others are ignored.

### Features

`features` turns optional features on (or off) by default while the theme is selected; the user's own choice under Settings → Appearance → Features wins. Names: `quickSwitcher`, `discover`, `conversationDetails`, `profilePanel`, `homeDms`.

`discover` is the core Discover channels setting under Layout. A theme's default holds until the user flips that switch; a user who already had it on keeps it on.

### Planned

A module package declares its API range, entry points, and requested capabilities inside the `"thelounge"` field of `package.json`:

```json
{
  "name": "thelounge-theme-discord",
  "version": "0.3.0",
  "thelounge": {
    "type": "theme",
    "css": "dist/theme.css",
    "api": "^1.0.0",
    "client": "dist/client.mjs",
    "clientCss": ["dist/client.css"],
    "capabilities": ["storage", "assets", "fetch", "rpc", "events", "irc.whois"],
    "publicMode": false
  }
}
```

| Field          | Type          | Notes                                                                                                  |
| -------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `api`          | semver range  | Required to enable module features (`semver.satisfies`). Checked at install and load.                  |
| `client`       | relative path | Browser ES module (`.mjs` or `.js`) loaded only when the theme is active (`type: "theme"` only in v1). |
| `clientCss`    | `string[]`    | Extra stylesheets added and removed alongside the client module.                                       |
| `capabilities` | `string[]`    | Allowed values: `storage`, `assets`, `fetch`, `rpc`, `events`, `irc.whois`. Unknown values fail load.  |
| `publicMode`   | `boolean`     | Opt in to run when `public: true`. Storage becomes memory-only; `assets` and `fetch` are disabled.     |

CSS themes without a module can still declare `styles` and `options`. The colour variables, style switch classes and logo variables they rely on are listed in the [CSS contract](./css.md).

## Install & backwards compatibility

- `thelounge install` prompts for packages requesting the advanced server API. Use `--allow-server-code` to approve during a non-interactive install. Upgrades keep the approval.
- Legacy themes without `api` continue loading `/themes/<name>.css` as before.
- Legacy plugins without `api` continue calling `onServerStart(PackageAPI)` unchanged.
- Themes that need a Node entry point must declare `thelounge.api: ["server"]` and receive approval.
