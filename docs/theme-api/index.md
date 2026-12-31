# Theme API

A theme can be more than a stylesheet: it can have options under Appearance, set core settings that its layout needs, and ship a small client module that adds to the interface. Other packages can use the same client module API, and, once the admin allows it, run code on the server.

- [Client API](./client.md): what a client module can do. Version 1; additions don't change the version, anything that would break a module does.
- [Server API](./server.md): for packages that need server code. Experimental, it may change between releases.
- [CSS contract](./css.md): colours, attributes and variables to rely on.
- [Example](./examples.md)
- [Security](./security.md)

Themes that are only CSS, and plugins made for The Lounge 4.x, keep working as they are.

## Package manifest

### Theme fields available now

| Field          | What it does                                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `css`          | The theme's stylesheet                                                                                                                                                                    |
| `themeColor`   | Browser toolbar colour                                                                                                                                                                    |
| `files`        | Other files the theme serves (fonts, extra stylesheets, its client module), each by its path. Folders work (`fonts/mono.woff2`), except a top folder named `x`                            |
| `client`       | Its client module, see [Client API](./client.md)                                                                                                                                          |
| `options`      | Settings under Appearance, in sections by `group` (see [CSS contract](./css.md#options))                                                                                                  |
| `settingsPage` | `true` to put `options` on a settings page of their own, named after the theme (see [CSS contract](./css.md#a-page-of-its-own))                                                           |
| `styles`       | Style switches (see [CSS contract](./css.md#style-switches))                                                                                                                              |
| `preview`      | Colours of its tile under Appearance                                                                                                                                                      |
| `drawsAvatars` | `true` if the theme draws profile pictures itself, see [CSS contract](./css.md#profile-pictures)                                                                                          |
| `customColors` | Which of the user's Accent and Custom colours it supports                                                                                                                                 |
| `coreSettings` | Core settings it sets while selected, see below                                                                                                                                           |
| `features`     | Optional features it turns on by default for its users, see below                                                                                                                         |
| `recommends`   | Packages that go well with it, shown under Appearance. `description` can have links: `[text](https://…)`. `install` can be `thelounge install` with a package name or `github:owner/repo` |

### Core settings

A theme whose layout doesn't work with a core setting can set it with `coreSettings`. While the theme is selected the setting has the theme's value and its row is hidden in Settings (and in its search). The user's own value is kept, saved and synced as usual, and comes back with any theme that doesn't set it.

```json
"coreSettings": {"compactSidebar": false, "showInputNick": false}
```

Themes can set: `compactSidebar`, `showInputNick`, `jumpToEnabled`, `filterDmsEnabled`, `showAllDMs`, `disableMutedUnread`, `enhancedUserListEnabled`, `enhancedContextMenuEnabled`, `coloredNicks`, `statusStyle` (`"dots"` or `"away"`). Values must have the setting's type; others are ignored.

### Features

`features` turns optional features on (or off) by default while the theme is selected; the user's own choice under Settings → Appearance → Features wins. Names: `quickSwitcher`, `discover`, `conversationDetails`, `profilePanel`, `homeDms`, `networkDms` (with `homeDms`, a network's direct messages are also a `.dm-section` in its `.channels`).

`discover` is the core Discover channels setting under Layout. A theme's default holds until the user flips that switch; a user who already had it on keeps it on.

CSS themes without a module can still declare `styles` and `options`. The colour variables, style switch classes and logo variables they rely on are listed in the [CSS contract](./css.md).

## Installing

```bash
thelounge install thelounge-theme-example            # from npm
thelounge install github:owner/repo                  # latest release, else the default branch
thelounge install github:owner/repo#v1.2.0           # a tag, branch or commit
thelounge install file:/path/to/thelounge-theme-example
```

A package from GitHub is pinned to the commit it was installed from, and needs a public repository. None of its scripts run, so commit built files. `thelounge outdated` and `thelounge upgrade` compare that commit with the latest release, or with the default branch when there are no releases. A package installed with a branch follows that branch, and one installed with a tag or commit stays there.

Packages with server code ask for permission (`--allow-server-code` gives it without asking). `thelounge packages allow|deny <name>` changes it later.

See [Themes & packages](/settings/server#themes-packages) for admins.
