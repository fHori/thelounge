# What's different

A quick overview of what Horizon Lounge adds on top of The Lounge. Follow the links in each section for full options and walkthroughs.

![Horizon Lounge in the Horizon theme](/screenshots/chat-overview.png)

## Search & storage

- **Full-history search**: Search across all saved messages with `from:`, `has:link`, and date filter chips, a calendar picker, and one-click jump to context ([Search & chat features](/settings/chat-features#full-history-search-jump-to-message)).
- **Fast loads & unlimited scrollback**: Database work runs on its own background thread so large histories load smoothly, scroll back without limit, and surface storage errors cleanly.
- **Bouncer catch-up**: Missed channel messages and DMs come back in time order after reconnects (on both Soju and ZNC).
- **Reversible upgrades & cleanup**: Move back to stock The Lounge anytime with `thelounge storage downgrade` (`stock`, `stock-4.6`, or `tetra`), or automatically prune old history with [`storagePolicy`](/settings/server#message-storage-retention).

## Themes, previews & compose

- **Seven built-in themes**: `Horizon`, `xseek`, `Midnight`, `Graphite`, and `Daylight` alongside `Default` and `Morning`, with per-theme accent, style switches, and custom colours ([Appearance](/settings/client#appearance)).
- **Link previews & inline YouTube**: Enabled by default for new installs, with configurable previews per message (`1–10`), side-by-side images, automatic history previews, direct media previews, and a resizable inline YouTube player ([Link previews](/settings/chat-features#link-previews-inline-youtube-player)).
- **Formatting toolbar & code blocks**: Select text on desktop for colours, spoilers, formatting, and a live preview, alongside syntax-highlighted ` ``` ` code blocks ([Formatting](/settings/chat-features#formatting-toolbar-spoilers)).
- **Emoji, GIF & sticker pickers**: Optional message-box pickers with server-side Giphy, Tenor, or KLIPY search and optional GIF rehosting ([Pickers](/settings/chat-features#emoji-gif-sticker-pickers)).

![Built-in themes and per-theme customisation](/screenshots/themes-appearance.png)

## Trackers, bouncers & IRC

- **Soju & ZNC bouncer sync**: Discover and toggle bouncer networks in **Settings → Bouncers** without losing history or scroll position ([Bouncers](/settings/client#bouncers)).
- **Tracker profiles & shoutbox bridges**: Right-click nicks to open tracker profiles (including behind soju and ZNC) and rewrite bridged shoutbox bots to the real sender ([Trackers & shoutbox](/settings/trackers)).
- **Replies, typing & presence**: Choose **Threaded** or **Quote** replies, receive-only typing indicators by default, live away status dots, and read-state sync across IRC clients (on servers that support `draft/read-marker`).
- **Noise control & navigation**: Collapsible netsplits ([`massEventDetection`](/settings/server#netsplit-collapsing-masseventdetection)), a pinnable DM sidebar section, `/rainbow`, and `/cleartopic`.
- **Settings, Help & 4.x plugins**: Searchable Settings (`/`), matching grouped Help menu, sectioned network forms, and compatibility with The Lounge 4.x plugins and themes.

![Soju bouncer network sync](/screenshots/bouncers.png)

## Uploads & security

- **Uploads**: Authenticated local hosting with 1–7 day auto-expiry, or direct uploads to Catbox, Zipline, rustypaste, and others ([File uploads](/settings/uploads)).
- **Hardened defaults**: Exponential login throttling ([`loginThrottle`](/settings/server#server-reverse-proxy)), stricter input handling, and rootless-friendly Docker (`user: "1000:1000"`, `read_only: true`, `cap_drop: [ALL]`).

## Theme Module API (Open Draft)

An upcoming module API (unimplemented draft) for scoped theme client/server modules and settings. See the [Theme Module API](/theme-api/) specification.
