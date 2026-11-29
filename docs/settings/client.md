# Client settings

User preferences are managed inside the web UI under **Settings** and take effect immediately without restarting the server.

## Sync across devices

In private mode (`public: false`), **Settings → General → Sync settings across devices** (`syncSettings`, enabled by default) stores your preferences on the server so other browsers pick them up automatically.

- **Synced settings**: highlights, highlight exceptions, away message, `notifyAllMessages`, appearance, uploads, tracker overrides, and input options.
- **Device-local settings**: browser notification permission (`desktopNotifications`) and notification sound (`notification`) always stay per-browser so you can mute a secondary device independently.

## Appearance

Settings open on this tab.

### Theme & messages

- **Theme** (`theme`): Switch between built-in and installed themes.
- **Show MOTD** (`motd`): Display server Message of the Day blocks on connect.
- **Include seconds in timestamps** (`showSeconds`) and **Use 12-hour clock** (`use12hClock`).
- **Hide unread badges on muted channels** (`disableMutedUnread`).
- **Beautify bridged messages** (`beautifyBridgedMessages`): Rewrite supported tracker shoutbox bot relays to display the original sender, formatted either in parentheses `(nick)` or as a normal nick (**Bridged nickname style**, `bridgedMessageNicksStyle`).
- **Auto-expand media** (`media`) and **Auto-expand websites** (`links`): Link previews, when server `prefetch` is enabled.
- **Status messages** (`statusMessages`): Show joins/parts/quits/nicks individually (`shown`), grouped together (`condensed`), or hidden (`hidden`).

### Layout

- **Enhanced user list** (`enhancedUserListEnabled`): Enhanced user list features provided by an active theme module.
- **Enhanced context menu** (`enhancedContextMenuEnabled`): Extra user context menu actions such as **Tracker Profile** links.
- **Show nick in input box** (`showInputNick`).
- **Jump to** (`jumpToEnabled`): The quick-jump filter in the sidebar.
- **Filter DMs** (`filterDmsEnabled`) and **Always show all DMs** (`showAllDMs`).
- **Compact sidebar** (`compactSidebar`): Tighter channel list spacing on desktop.

### Visual aids & custom CSS

- **Colored nicknames** (`coloredNicks`).
- **Online status indicators**: A dot for whether people are online or away, in query windows and the user list. **Only show away status the server keeps up to date** hides the user list dots on servers without IRCv3 `away-notify`, where they would go stale; it also makes big channels lighter.
- **Autocomplete** (`autocomplete` + `nickPostfix`, e.g. `", "`).
- **Custom stylesheet** (`userStyles`): Per-user CSS overrides, applied live. If broken CSS ever locks you out of the UI, append `?nocss` to your Horizon Lounge URL to load without user styles.

## Notifications

- **Push notifications**: Subscribe to Web Push notifications when served over HTTPS.
- **Browser notifications** (`desktopNotifications`) and **Notification sound** (`notification`, off by default).
- **Notify on all messages** (`notifyAllMessages`): Notify for every message, not just highlights and DMs.
- **Highlights** (`highlights`) and highlight exceptions (`highlightExceptions`): Comma-separated match patterns and exclusion words.

## General

| Setting                     | Default        | Description                                                                                                                                |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Native app**              |                | Install as a standalone app, or handle `irc://` links, where the browser supports it.                                                      |
| **File uploads**            | Local          | **Strip image metadata** (`uploadCanvas`), upload host, API URL/key, and TTL. See [File uploads](/settings/uploads).                       |
| **Rainbow hotkey**          | On             | Toggle rainbow text formatting with `Ctrl+R` (`enableRainbowHotkey`). `/rainbow` and `/rgb` always work.                                   |
| **Reply to message button** | On             | A reply action on messages (`enableReplyToMessage`); **Plain text quote in reply** (`replyToMessagePlainText`) drops IRC formatting codes. |
| **Typing indicators**       | Send & receive | Show who is typing and tell others when you are (`typing`): send & receive, receive only, or off. Needs IRCv3 `+typing` on the network.    |
| **Away message**            | Empty          | Away status sent automatically when no Horizon Lounge browser sessions are open (`awayMessage`).                                           |

## Trackers & Account

- **Trackers**: Manage personal tracker profile links and overrides. See [Trackers & shoutbox](/settings/trackers).
- **Account** (private mode): Change your password and inspect or revoke active sessions.
