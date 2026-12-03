# Client settings

User preferences are managed inside the web UI under **Settings** and take effect immediately without restarting the server. The menu groups the pages; **Find a setting** at the top (or `/`) searches all of them.

## Sync across devices

In private mode (`public: false`), **Settings → Account → Same settings on all your devices** (`syncSettings`, enabled by default) stores your preferences on the server so other browsers pick them up automatically.

- **Synced settings**: highlights, highlight exceptions, away message, `notifyAllMessages`, appearance, uploads, tracker overrides, and input options.
- **Device-local settings**: browser notification permission (`desktopNotifications`) and notification sound (`notification`) always stay per-browser so you can mute a secondary device independently.

## Appearance

Settings open on this page.

- **Theme** (`theme`): Built-in themes (**Default**, **Morning**, **Horizon**, **xseek**, **Midnight**, **Graphite**, and **Daylight**) plus installed themes.
- **Theme customisation** (`themeCustom`, `themeStyleOff`, saved per theme):
  - **Accent**: Colours buttons, links, focus rings, selection, and the logo (button text and link colours adjust automatically for contrast).
  - **Theme style**: Switches for **theme font**, **rounded corners**, **glows**, **shadows**, and **layout** details. Only switches supported by the active theme are shown; turning them off keeps the theme's colours.
  - **Custom colours**: Override **Background**, **Sidebar**, **Menus**, **Borders**, **Text**, **Secondary text**, **Sidebar text**, **Mentions**, and **Mention marker**, with live contrast warnings and per-field or full reset.

![Built-in themes and per-theme customisation](/screenshots/themes-appearance.png)

- **Layout**: **Compact sidebar** (`compactSidebar`), **Show your nick in the input box** (`showInputNick`), **Jump to box in the sidebar** (`jumpToEnabled`), **Filter box for direct messages** (`filterDmsEnabled`), **List every direct message** (`showAllDMs`), **Hide unread counts on muted channels** (`disableMutedUnread`), **Enhanced user list** (`enhancedUserListEnabled`, groups users by server-provided `SPGROUPS` roles), **Enhanced menus for users and channels** (`enhancedContextMenuEnabled`, adds actions such as **Tracker Profile**), **Previews per message** (`previewsPerMessage`, `1–10`, default `5`, applies to new messages and syncs to the server even when settings sync is off), and **Load history previews** (`historyPreviews`, default on, automatically fetches previews for links in history that have none).
- **Coloured nicknames** (`coloredNicks`).
- **Online status dots**: **Off**, **Live only** (the default: no user list dots on servers without IRCv3 `away-notify`, where they would go stale; also lighter in big channels) or **Always**. Stored as `statusIndicators` and `statusIndicatorsLiveOnly`. **Status style** (`statusStyle`): **Dots** (green online, grey away, red offline) or **zzz when away** (nothing while someone's online, a small zzz when they're away, a faint ring when offline).
- **App**: Install as a standalone app, or open `irc://` links, where the browser supports it.
- **Custom stylesheet** (`userStyles`): Per-user CSS, applied live. If broken CSS ever locks you out, append `?nocss` to your Horizon Lounge URL to load without it.

## Messages

![Messages settings page](/screenshots/settings-messages.png)

- **Clock** (`use12hClock`) and **Show seconds** (`showSeconds`).
- **Status messages** (`statusMessages`): Joins, parts, quits, kicks, nick and mode changes shown one by one, condensed, or hidden.
- **Server message of the day** (`motd`).
- **Formatting**: **Show code formatting** (`codeFormatting`, on) shows `` `backticks` `` and ` ``` ` blocks as code; they're sent as typed. **Colour code blocks** (`codeHighlighting`, on) colours blocks that name their language (` ```sh `, ` ```js `, Python, Go, Rust, C/C++, SQL, JSON, YAML, HTML, CSS, diff and more). **Join pasted lines** (`blendLines`, off, experimental) draws lines one person sends within 2 seconds as one message, so a ` ``` ` block pasted on a server without multiline shows as one block.
- **Link previews**, when the server has `prefetch` on: **Expand images and videos** (`media`), **Expand website previews** (`links`), and **Play YouTube videos here** (`youtubePlayer`, default on when the server has `youtubeEmbed` on; drag the corner grip while playing to resize, double-click to reset). Multiple images in one message share a row, direct GIF/media links preview the file directly, and images that fail to load show an error message instead of staying blank.
- **Bridged shoutbox messages**: **Show as the original sender** (`beautifyBridgedMessages`) for supported tracker shoutbox bots, with the nick shown as `(nick)` or `nick` (`bridgedMessageNicksStyle`).

## Input and typing

![Input and typing settings page](/screenshots/settings-input.png)

| Setting                        | Default        | Description                                                                                                                               |
| ------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Typing indicators**          | Receive only   | Show who is typing (`typing`); **Send and receive** also tells others when you are. Needs a network that allows `+typing`.                |
| **Autocomplete**               | On             | Suggest nicks, channels and commands (`autocomplete`), with **Text after a completed nick** (`nickPostfix`, e.g. `", "`).                 |
| **Reply style**                | Threaded       | **Threaded** uses IRCv3 `+reply` where supported; **Quote** always quotes (`replyStyle`). Networks without threaded replies always quote. |
| **Quote-reply button**         | On             | On networks without threaded replies, quote a message into the input (`enableReplyToMessage`).                                            |
| **Quote without formatting**   | Off            | Drop IRC bold, colours and italics when quoting (`replyToMessagePlainText`).                                                              |
| **Send code as IRC monospace** | Off            | Also send `` `code` `` and the lines of ` ``` ` blocks in IRC monospace, for clients that show it (`codeAsMonospace`). Backticks stay.    |
| **Emoji picker**               | Off            | Show an emoji picker in the message box (`emojiPicker`).                                                                                  |
| **GIF picker**                 | Off            | Show a GIF search picker in the message box; GIFs are sent as links (`gifPicker`). Requires server `gifs.enable`.                         |
| **GIF search**                 | Server default | Choose the GIF search provider (`gifProvider`: Giphy, Tenor, or KLIPY) when more than one has a key on the server.                        |
| **Sticker picker**             | Off            | Show a stickers tab from a sticker-capable GIF provider (`stickerPicker`).                                                                |
| **Rehost GIFs**                | Off            | Upload picked GIFs to your configured file host (**Settings → Uploads**) and send that link (`gifRehost`). Requires `fileUpload`.         |
| **Picker buttons**             | Auto           | Combine pickers into one tabbed button or show separate buttons (`pickerButtons`: **Auto** uses one on phones, **One**, or **Separate**). |
| **Rainbow text with Ctrl+R**   | On             | `enableRainbowHotkey`. `/rainbow` and `/rgb` always work.                                                                                 |

## Notifications

- **Browser notifications** (`desktopNotifications`), **Play a sound** (`notification`, off by default) and **Notify for every message** (`notifyAllMessages`).
- **Push notifications**: Web Push, when served over HTTPS.
- **Also highlight** (`highlights`) and **Never highlight** (`highlightExceptions`): comma-separated words. Per-network highlights can also be set on each network's **Edit** page.

## Uploads

Shown when the server has file uploads on. **Strip image metadata** (`uploadCanvas`), and where files go: upload host, API address and key, and how long files are kept. See [File uploads](/settings/uploads).

## Trackers

Personal tracker profile links and overrides, editable in place. See [Trackers & shoutbox](/settings/trackers).

## Bouncers

Private mode only: connect a **Soju** or **ZNC** bouncer to discover and sync its networks.

![Soju bouncer sync in Settings → Bouncers](/screenshots/bouncers.png)

- **Add new networks automatically**: Automatically add networks discovered on the bouncer, or leave off to toggle networks individually.
- **Networks**: Toggle each discovered network on or off. Switching off a connected network asks for confirmation; turning it back on restores its saved history and scroll position.
- **Reconnect catch-up**: Missed channel messages and DMs are fetched automatically after reconnects (`CHATHISTORY` on soju, playback on ZNC).

## Account

Private mode only: change your password, the **Away message** (`awayMessage`, set while no browser has Horizon Lounge open), settings sync, and active sessions.
