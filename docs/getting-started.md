# Getting started

Horizon Lounge is a self-hosted web IRC client built on The Lounge, with faster search and history, built-in themes, bouncer sync, and tracker-friendly extras.

::: warning Moving from another version of The Lounge?
Back up your data folder first. On first start, Horizon Lounge upgrades your message database so full-history search works — older builds can't open it directly unless you run `thelounge storage downgrade` first. See [Migrating](/migrating) before switching an existing setup.
:::

## Run with Docker (recommended)

Save this as `compose.yaml` and run `docker compose up -d`:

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

Once it's running, create your first user account:

```sh
docker compose exec thelounge thelounge add <name>
```

Then open `http://localhost:9000` in your browser and sign in.

::: tip Link previews are on by default
New installs automatically fetch link previews and cache preview images on your server. If you'd rather turn that off, set `prefetch: false` in `config.js`. Existing installs keep whatever they already had.
:::

### Picking an image tag

Version numbers follow `year.feature.fix` — for example, `2026.13.1` is the 13th feature release of 2026 with one fix release on top.

| Tag              | Best for                                                    |
| ---------------- | ----------------------------------------------------------- |
| `latest`         | Always staying on the newest release                        |
| `2026.13`        | Getting bug fixes and security updates without new features |
| `2026.13.1`      | Locking to an exact version and upgrading on your own terms |
| `edge`           | Trying unreleased changes straight from `master`            |
| `preview-<name>` | Testing a specific feature branch when asked                |

For locked-down non-root containers, Unraid, `/config` mounts, and CLI tips, see [Docker](/DOCKER).

## Run from source

Requires **Node.js 22**.

```sh
git clone https://github.com/fHori/thelounge.git
cd thelounge
corepack enable
yarn install
NODE_ENV=production yarn build
yarn start
```

## Next steps

- Browse [What's different](/features) for a tour of everything added in Horizon Lounge.
- Tweak your look, bouncers, pickers, and replies in [Client settings](/settings/client).
- Configure reverse proxies, uploads, or cleanup rules in [Server configuration](/settings/server).
