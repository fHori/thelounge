# Client settings

User preferences are managed inside the web UI under **Settings** and take effect immediately without restarting the server. The menu groups the pages; **Find a setting** at the top (or `/`) searches all of them.

## Sync across devices

In private mode (`public: false`), **Settings → Account → Same settings on all your devices** (`syncSettings`, enabled by default) stores your preferences on the server so other browsers pick them up automatically.

- **Synced settings**: highlights, highlight exceptions, away message, `notifyAllMessages`, appearance, uploads, tracker overrides, and input options.
- **Device-local settings**: browser notification permission (`desktopNotifications`) and notification sound (`notification`) always stay per-browser so you can mute a secondary device independently.

## Appearance

Settings open on this page.

- **Theme** (`theme`): Built-in and installed themes.
- **Layout**: **Compact sidebar** (`compactSidebar`), **Show your nick in the input box** (`showInputNick`), **Jump to box in the sidebar** (`jumpToEnabled`), **Filter box for direct messages** (`filterDmsEnabled`), **List every direct message** (`showAllDMs`), **Hide unread counts on muted channels** (`disableMutedUnread`), **Enhanced user list** (`enhancedUserListEnabled`, from an active theme module) and **Enhanced menus for users and channels** (`enhancedContextMenuEnabled`, adds actions such as **Tracker Profile**).
- **Coloured nicknames** (`coloredNicks`).
- **Online status dots**: **Off**, **Live only** (the default: no user list dots on servers without IRCv3 `away-notify`, where they would go stale; also lighter in big channels) or **Always**. Stored as `statusIndicators` and `statusIndicatorsLiveOnly`. **Status style** (`statusStyle`): **Dots** (green online, grey away, red offline) or **zzz when away** (nothing while someone's online, a small zzz when they're away, a faint ring when offline).
- **App**: Install as a standalone app, or open `irc://` links, where the browser supports it.
- **Custom stylesheet** (`userStyles`): Per-user CSS, applied live. If broken CSS ever locks you out, append `?nocss` to your Horizon Lounge URL to load without it.

## Messages

- **Clock** (`use12hClock`) and **Show seconds** (`showSeconds`).
- **Status messages** (`statusMessages`): Joins, parts, quits, kicks, nick and mode changes shown one by one, condensed, or hidden.
- **Server message of the day** (`motd`).
- **Formatting**: **Show code formatting** (`codeFormatting`, on) shows `` `backticks` `` and ` ``` ` blocks as code; they're sent as typed. **Colour code blocks** (`codeHighlighting`, on) colours blocks that name their language (` ```sh `, ` ```js `, Python, Go, Rust, C/C++, SQL, JSON, YAML, HTML, CSS, diff and more). **Join pasted lines** (`blendLines`, off, experimental) draws lines one person sends within 2 seconds as one message, so a ` ``` ` block pasted on a server without multiline shows as one block.
- **Link previews**, when the server has `prefetch` on: images and videos (`media`), websites (`links`), and playing YouTube videos in the preview (`youtubePlayer`, when the server has `youtubeEmbed` on).
- **Bridged shoutbox messages**: **Show as the original sender** (`beautifyBridgedMessages`) for supported tracker shoutbox bots, with the nick shown as `(nick)` or `nick` (`bridgedMessageNicksStyle`).

## Input and typing

| Setting                        | Default      | Description                                                                                                                            |
| ------------------------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Typing indicators**          | Receive only | Show who is typing (`typing`); **Send and receive** also tells others when you are. Needs a network that allows `+typing`.             |
| **Autocomplete**               | On           | Suggest nicks, channels and commands (`autocomplete`), with **Text after a completed nick** (`nickPostfix`, e.g. `", "`).              |
| **Quote-reply button**         | On           | On networks without threaded replies, quote a message into the input (`enableReplyToMessage`).                                         |
| **Quote without formatting**   | Off          | Drop IRC bold, colours and italics when quoting (`replyToMessagePlainText`).                                                           |
| **Send code as IRC monospace** | Off          | Also send `` `code` `` and the lines of ` ``` ` blocks in IRC monospace, for clients that show it (`codeAsMonospace`). Backticks stay. |
| **Rainbow text with Ctrl+R**   | On           | `enableRainbowHotkey`. `/rainbow` and `/rgb` always work.                                                                              |

## Notifications

- **Browser notifications** (`desktopNotifications`), **Play a sound** (`notification`, off by default) and **Notify for every message** (`notifyAllMessages`).
- **Push notifications**: Web Push, when served over HTTPS.
- **Also highlight** (`highlights`) and **Never highlight** (`highlightExceptions`): comma-separated words. Per-network highlights can also be set on each network's **Edit** page.

## Uploads

Shown when the server has file uploads on. **Strip image metadata** (`uploadCanvas`), and where files go: upload host, API address and key, and how long files are kept. See [File uploads](/settings/uploads).

## Trackers

Personal tracker profile links and overrides. See [Trackers & shoutbox](/settings/trackers).

## Account

Private mode only: change your password, the **Away message** (`awayMessage`, set while no browser has Horizon Lounge open), settings sync, and active sessions.
