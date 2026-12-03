# Horizon Lounge

[![Latest release](https://img.shields.io/github/v/release/fHori/thelounge?sort=semver&display_name=tag&label=latest)](https://github.com/fHori/thelounge/releases/latest)
[![Edge build](https://img.shields.io/github/actions/workflow/status/fHori/thelounge/build.yml?branch=master&label=edge)](https://github.com/fHori/thelounge/actions/workflows/build.yml?query=branch%3Amaster)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io%2Ffhori%2Fthelounge-2496ED?logo=docker&logoColor=white)](https://github.com/fHori/thelounge/pkgs/container/thelounge)
[![License](https://img.shields.io/github/license/fHori/thelounge)](LICENSE)

Fork of the popular self-hosted web IRC client with tracker focused tweaks, better performance and a focus on expandability.

**[Documentation →](https://fhori.github.io/thelounge/)**

![Horizon Lounge chat overview in the Horizon theme](docs/public/screenshots/chat-overview.png)

## What's different

- **Full-history search**: Search all saved messages with `from:`, `has:link`, and date filter chips, a calendar picker, and instant jump to any result or mention
- **Fast & smooth on big histories**: Unlimited scrollback with SQLite running on a background thread so slow disks never freeze chat
- **Seven built-in themes**: `Horizon`, `xseek`, `Midnight`, `Graphite`, and `Daylight` alongside `Default` and `Morning`, with per-theme accent colours, custom colours, and style switches
- **Soju & ZNC bouncer sync**: Discover and toggle bouncer networks in **Settings → Bouncers** without losing history or scroll position, plus automatic reconnect catch-up and tracker matching behind soju
- **Rich link previews & inline YouTube**: On by default for new installs, with 1–10 previews per message, side-by-side image rows, automatic history previews, direct GIF/media previews, and a resizable inline YouTube player
- **Formatting toolbar, code blocks & pickers**: Select text on desktop for colours, spoilers, formatting, and a live preview; syntax-highlighted ` ``` ` code blocks; plus optional emoji, GIF (with rehosting), and sticker pickers
- **Tracker & shoutbox support**: Right-click users to open their tracker profile, and rewrite bridged shoutbox bots to show the real sender
- **Cleaner chat & sidebar**: Collapsible netsplits, a dedicated DM section with pinning and filtering, clickable threaded or quoted replies, plus `/rainbow` and `/cleartopic`
- **Flexible uploads**: Authenticated local hosting with 1–7 day auto-expiry, or direct uploads to Catbox, Zipline, rustypaste, and more
- **Modern Settings, Help & 4.x plugins**: Searchable Settings (`/`), matching Help menu, sectioned network forms with per-network highlights, and compatibility with The Lounge 4.x plugins and themes
- **Hardened defaults**: Login throttling, authenticated uploads, safer input handling, and a rootless-friendly Docker image
- **Presence & sync**: Receive-only typing indicators by default, live online/away dots, and read-state sync across IRC clients

### Screenshots

| **xseek** · Formatting toolbar & live preview                                   | **Midnight** · Search filter chips & calendar                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ![xseek formatting toolbar](docs/public/screenshots/theme-xseek-formatting.png) | ![Midnight search filters](docs/public/screenshots/theme-midnight-search.png) |

| **Graphite** · GIF, sticker & emoji pickers                             | **Daylight** · Built-in light theme                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![Graphite pickers](docs/public/screenshots/theme-graphite-pickers.png) | ![Daylight light theme](docs/public/screenshots/theme-daylight-chat.png) |

| **Horizon** · Themes & custom colours                                       | **Horizon** · Soju & ZNC bouncer sync                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| ![Appearance theme settings](docs/public/screenshots/themes-appearance.png) | ![Soju bouncer sync](docs/public/screenshots/bouncers.png) |

## Docker

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    environment:
      - PUID=1000
      - PGID=1000
    volumes:
      - ./thelounge:/var/opt/thelounge
    ports:
      - "9000:9000"
    restart: unless-stopped
```

Add a user with `docker compose exec thelounge thelounge add <name>`.

Link previews are on by default: the server fetches links posted in chat and
keeps copies of their images. Set `prefetch: false` in `config.js` to turn them
off. Existing installs keep their current setting.

`latest` is the newest release. Versions read year, feature release, fix:
`2026.13.1` is the 13th feature release of 2026 with one fix on top. Pin
`2026.13` to get its fixes but no new features, pin `2026.13.1` to upgrade on
your own schedule, or use `edge` for the newest unreleased changes.
More options in [Docker](docs/DOCKER.md).

## Coming from another version

Back up your data folder first. Your message history is upgraded on first start,
and other versions of The Lounge cannot read it directly afterwards. Use
`thelounge storage downgrade` to convert the database back for stock The Lounge
or `cmd430` if needed. See the [migration guide](docs/migrating.md) for
LinuxServer.io, `cmd430`, and official image steps.

## From source

Needs Node.js 22.

```sh
git clone https://github.com/fHori/thelounge.git
cd thelounge
corepack enable
yarn install
NODE_ENV=production yarn build
yarn start
```

## Documentation & configuration

- **[Horizon Lounge docs](https://fhori.github.io/thelounge/)**: Docker, migration, server & client settings, file uploads, trackers, and chat features.
- Fork-specific `config.js` options are also documented inline in [`defaults/config.js`](defaults/config.js).

## Credits

Builds upon [The Lounge](https://github.com/thelounge/thelounge) and
[Tetrahydroc's fork](https://github.com/tetrahydroc/thelounge). See
[Credits](docs/credits.md).

## Reporting issues

Found a bug? [Open an issue](https://github.com/fHori/thelounge/issues).
For security problems, please don't open a public issue; see
[SECURITY.md](SECURITY.md).

## Development

This project leverages AI-assisted development workflows. All architecture,
logic, and code are planned, reviewed, and audited by human maintainers,
backed by automated test suites.

## License

MIT
