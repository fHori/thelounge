# Horizon Lounge

[![Latest release](https://img.shields.io/github/v/release/fHori/thelounge?sort=semver&display_name=tag&label=latest)](https://github.com/fHori/thelounge/releases/latest)
[![Edge build](https://img.shields.io/github/actions/workflow/status/fHori/thelounge/build.yml?branch=master&label=edge)](https://github.com/fHori/thelounge/actions/workflows/build.yml?query=branch%3Amaster)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io%2Ffhori%2Fthelounge-2496ED?logo=docker&logoColor=white)](https://github.com/fHori/thelounge/pkgs/container/thelounge)
[![License](https://img.shields.io/github/license/fHori/thelounge)](LICENSE)

Modern self-hosted web IRC built on The Lounge, with fast full-history search, built-in themes, bouncer sync, rich media previews, and tracker-friendly extras.

**[Documentation →](https://fhori.github.io/thelounge/)**

![Horizon Lounge chat overview in the Horizon theme](docs/public/screenshots/chat-overview.png)

## What's different

- **Instant full-history search**: Search every message you've ever saved with `from:`, `has:link`, and date filter chips, a calendar picker, and one-click jump back to the conversation
- **Built for huge channels**: Unlimited scrollback with background SQLite storage and a virtualised user list so millions of messages and thousands of users stay snappy ([Performance benchmarks](docs/performance.md))
- **Seven built-in themes**: Switch between `Horizon`, `xseek`, `Midnight`, `Graphite`, `Daylight`, `Default`, and `Morning`, and personalise accent colours, palettes, and style switches per theme
- **Soju & ZNC bouncer sync**: Discover and toggle bouncer networks in **Settings → Bouncers** without losing history or your place, with automatic reconnect catch-up and tracker matching behind soju
- **Rich previews & inline YouTube**: Side-by-side image rows, automatic history previews, direct GIF and media previews, configurable preview counts, and a resizable inline YouTube player
- **Formatting, code & pickers**: Highlight text on desktop for colours, spoilers, formatting, and a live preview, share syntax-highlighted ` ``` ` code blocks, and drop in emoji, GIFs (with rehosting), and stickers
- **Trackers & shoutbox bridges**: Right-click any user on a tracker network to open their profile, with bridged shoutbox bots rewritten to show the real person talking
- **Cleaner chat & sidebar**: Collapsed netsplits, a dedicated pinnable DM sidebar, clickable threaded or quoted replies, typing indicators, live away dots, read-state sync across clients, plus `/rainbow` and `/cleartopic`
- **Flexible file uploads**: Host files locally with 1–7 day auto-expiry, or upload straight to Catbox, Zipline, rustypaste, and other favourite hosts
- **Modern Settings, Help & 4.x plugins**: Press `/` to search any setting, browse the redesigned Help menu, and keep using plugins and themes made for The Lounge 4.x
- **Theme API**: Themes and packages can add options, layout and features, and install from npm or GitHub ([Theme API](docs/theme-api/index.md))
- **Hardened out of the box**: Login throttling, authenticated uploads, safer input handling, and a rootless-friendly Docker image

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

- **[Horizon Lounge docs](https://fhori.github.io/thelounge/)**: Getting started, performance benchmarks, Docker, migration, server & client settings, file uploads, trackers, and chat features.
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
