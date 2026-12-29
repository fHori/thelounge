# What's different

Horizon Lounge builds on The Lounge with a focus on speed, modern chat features, and quality-of-life improvements for everyday IRC and private trackers.

![Horizon Lounge in the Horizon theme](/screenshots/chat-overview.png)

## Faster search & smoother history

- **Search everything you've ever saved**: Search your whole history (not just what's loaded in your tab) with `from:`, `has:link`, and date filter chips, a calendar picker, and one-click jump back to the conversation ([Search & chat features](/settings/chat-features#full-history-search-jump-to-message)).
- **No more freezing on big channels**: Database reads and writes run in the background, so long histories load quickly and scroll back without limit. See [Performance](/performance) for NVMe SSD benchmarks against standard The Lounge.
- **Automatic catch-up after disconnects**: Missed channel messages and DMs come back in order when reconnecting through Soju or ZNC.
- **Easy to roll back or trim**: Convert your database back to stock The Lounge anytime with `thelounge storage downgrade`, or let [`storagePolicy`](/settings/server#message-history-cleanup) clean up old history automatically.

## Better look & richer chat

- **Seven built-in themes**: Switch between `Horizon`, `xseek`, `Midnight`, `Graphite`, `Daylight`, `Default`, and `Morning`, and tune accent colours, styles, and custom colours per theme ([Appearance](/settings/client#appearance)).
- **Link previews & inline YouTube**: Turned on by default for new installs, with 1–10 previews per message, side-by-side images, automatic history previews, direct GIF/media previews, and a resizable inline YouTube player ([Link previews](/settings/chat-features#link-previews-inline-youtube-player)).
- **Formatting toolbar & code blocks**: Highlight text in the message box on desktop for colours, spoilers, formatting, and a live preview, alongside syntax-highlighted ` ``` ` code blocks ([Formatting](/settings/chat-features#formatting-toolbar-spoilers)).
- **Optional emoji, GIF & sticker pickers**: Turn them on in settings to search Giphy, Tenor, or KLIPY through your server, with optional GIF rehosting ([Pickers](/settings/chat-features#emoji-gif-sticker-pickers)).

![Built-in themes and per-theme customisation](/screenshots/themes-appearance.png)

## Built for bouncers, trackers & busy networks

- **Soju & ZNC bouncer sync**: Add your bouncer in **Settings → Bouncers** to sync networks automatically or toggle them on and off without losing your history or scroll spot ([Bouncers](/settings/client#bouncers)).
- **Tracker profiles & shoutbox bots**: Right-click a user to open their tracker profile (including behind Soju and ZNC), and see the real sender on bridged shoutbox messages ([Trackers & shoutbox](/settings/trackers)).
- **Modern replies & presence**: Choose **Threaded** or **Quote** replies, see who's typing without broadcasting by default, get live away status dots, and keep read state synced across your IRC clients.
- **Less clutter**: Netsplit storms collapse into one line, direct messages get their own pinnable sidebar section, and `/rainbow` and `/cleartopic` are built in.
- **Cleaner Settings, Help & 4.x plugins**: Press `/` to search any setting, browse the redesigned Help menu, and keep using plugins and themes made for The Lounge 4.x.

![Soju bouncer network sync](/screenshots/bouncers.png)

## Uploads & safer defaults

- **Flexible file uploads**: Host files locally with 1–7 day auto-expiry, or upload straight to Catbox, Zipline, rustypaste, and others, always behind your login ([File uploads](/settings/uploads)).
- **Hardened out of the box**: Built-in login throttling, safer input handling, and a Docker image ready for rootless read-only setups.

## Themes & packages that add more

- **Install from npm or GitHub**: `thelounge install github:owner/repo` ([Installing packages](/settings/server#themes-packages)).
- **Theme API**: Themes can have their own options and layout, and packages can add to the interface ([Theme API](/theme-api/)).
- **Profile pictures**: Shown before names in every theme once a package provides them, or from the avatars people set on IRC with the experimental **Profile metadata** switch on.
- **Optional features**: Quick switcher, conversation details, profiles next to private conversations, and all conversations in one list ([Features](/settings/client#features)).
