# What's different

Highlights and additions included in Horizon Lounge.

## Search & message history

- **Full-history FTS search**: Search across your entire SQLite message history instead of only recently loaded buffers, with results streaming in as they are found. Narrow searches with `from:nick`, `has:link`, `on:`, `before:`, and `after:` filter chips (including nick suggestions and a calendar picker), then click any result or mention to jump straight to it.

![Full-history search filter chips and calendar picker](/screenshots/search-filters.png)

- **Unlimited scrollback & fast loads**: Long channel histories load incrementally with stable cursor pagination without freezing the browser or server.
- **Dedicated SQLite worker**: Database reads and writes run on a separate thread so slow disks do not stall IRC traffic or UI updates, and storage outages are reported directly to connected sessions.
- **Bouncer reconnect catch-up**: Missed channel messages and DMs catch up automatically in time order after reconnects via IRCv3 `CHATHISTORY` on soju and playback on ZNC.
- **Reversible storage upgrades (`thelounge storage downgrade`)**: Converts an upgraded SQLite database back for stock The Lounge (`stock` / `stock-4.6`) or `tetra` (4.4 / `cmd430`) if you ever move back.
- **`storagePolicy`**: Optional background cleanup for old SQLite entries (`statusOnly` or `everything` older than `maxAgeDays`).

## Themes, previews & compose tools

- **Seven built-in themes & customisation**: Five new themes (`Horizon`, `xseek`, `Midnight`, `Graphite`, and `Daylight`) alongside `Default` and `Morning`, with per-theme accent colour, custom colours with contrast warnings, and style switches (theme font, rounded corners, glows, shadows, and layout details) under **Settings → Appearance**.

![Built-in themes and per-theme customisation in Settings → Appearance](/screenshots/themes-appearance.png)

- **Link previews & resizable YouTube player**: Enabled by default for new installs (`prefetch` and `prefetchStorage`). Configure previews per message (1–10), view multiple images in one message side by side, load previews automatically for links in history, preview direct GIF/media files instead of web pages, and play YouTube videos inline with a resizable corner grip (`youtube-nocookie.com`).

![Chat overview showing threaded replies, side-by-side images, YouTube preview, and syntax-highlighted code blocks](/screenshots/chat-overview.png)

![Inline YouTube player with corner resize grip](/screenshots/youtube-player.png)

- **Formatting toolbar & code blocks**: Selecting text in the message box on desktop opens a formatting toolbar (bold, italic, underline, strikethrough, code, spoiler, text and background colours, rainbow, clear) with a live preview of the draft. `` `backticks` `` and language-tagged ` ``` ` blocks render with syntax highlighting.

![Desktop formatting toolbar with colour palette and live preview](/screenshots/formatting-toolbar.png)

- **Emoji, sticker & GIF pickers**: Optional pickers in the message box (off by default, **Settings → Input and typing**). GIF search runs on the server ([`gifs`](/settings/server)) across Giphy, Tenor, and KLIPY, with optional rehosting to your configured upload backend.

![GIF, sticker, and emoji picker in the message box](/screenshots/pickers.png)

## Trackers, bouncers & IRC quality of life

- **Soju & ZNC bouncer sync**: Add a Soju or ZNC bouncer in **Settings → Bouncers** to discover and sync its networks automatically or toggle them individually. Turning a connected network off prompts for confirmation and keeps its history and scroll position when turned back on.

![Soju bouncer network sync in Settings → Bouncers](/screenshots/bouncers.png)

- **Tracker profiles**: Right-click a nick on a configured network to open their profile on the tracker website (`{nick}` or `{ident}` resolution), including on networks behind soju and ZNC. Edit trackers in place under **Settings → Trackers** or configure server-wide entries under `trackers` in `config.js`.
- **Shoutbox bridge matchers**: Messages relayed by tracker shoutbox bots are rewritten to show the real sender and link to their tracker profile.
- **Collapsible netsplits (`massEventDetection`)**: Rapid join/part/quit storms collapse into a single summary line in the UI while preserving full events in storage. Defaults to `10` status messages in `10s`, cooling down after `10s`, and refreshing `NAMES` afterward.
- **Direct messages sidebar**: Private messages appear in their own sidebar section with channel/DM pinning.
- **Read marker sync (`draft/read-marker`)**: On servers and bouncers that support it (soju, Ergo), opening a channel marks it read on your other IRC clients, and reading it elsewhere clears the unread badge here. A channel left open in a background tab does not count as read. Needs `server-time`, which those servers offer.
- **Replies & commands**: Choose **Threaded** or **Quote** reply style (**Settings → Input and typing**). Threaded replies use IRCv3 `+reply` where supported; elsewhere replies use the reply bar and show clickable quoted-reply previews (clicking jumps to the quoted message or searches for it if it isn't loaded), plus `/rainbow` and `/cleartopic`.
- **Redesigned Settings, Help & 4.x plugin compatibility**: Settings and Help both use grouped menus with a **Find a setting** search bar (`/`), sectioned add/edit network forms with per-network custom highlights, and compatibility with plugins and themes made for The Lounge 4.x.

![Redesigned Help menu matching Settings](/screenshots/help-menu.png)

- **Typing indicators & live away status**: Receive-only typing indicators by default above the input box (or send-and-receive on networks with `+typing`), plus online/away status dots (or `zzz` when away) that default to live-only on servers with `away-notify`.

## File uploads & security

- **Authenticated uploads**: Upload endpoints require a logged-in session.
- **Multiple backends**: Upload to Catbox, Zipline, rustypaste, and other configured providers, or host locally under `${THELOUNGE_HOME}/uploads`.
- **Local auto-expiry**: Users can opt into `1-7` day automatic expiration for local uploads; an hourly sweep removes expired files.
- **Input, login & container hardening**: Exponential login throttling (`loginThrottle`), malformed IRC or client payloads cannot crash the server, and the Docker image supports locked-down `user: "1000:1000"` + `read_only: true` + `cap_drop: [ALL]` setups.

## Theme Module API (Open Draft)

An upcoming module API (currently an open, unimplemented draft) will let themes ship scoped client/server modules, declarative settings, RPC endpoints, and tracker profile integrations. See the [Theme Module API](/theme-api/) draft specification.
