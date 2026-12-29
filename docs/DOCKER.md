# Running in Docker

Horizon Lounge keeps all of its data (config, users, message history, and uploads) in one folder (`/var/opt/thelounge`) and listens on port `9000`.

By default it runs as UID/GID `1000:1000`, matching the official The Lounge image, so an existing data folder can be mounted straight in.

## Picking an image tag

Versions read `year.feature.fix`: for example, `2026.13.1` is the 13th feature release of 2026 with one fix release on top. The middle number bumps for new features or storage changes; the last number bumps for fixes and security rebuilds.

| Tag              | When to use it                                               |
| ---------------- | ------------------------------------------------------------ |
| `latest`         | Follow every new release                                     |
| `2026.13`        | Get fixes and security rebuilds for v13 without new features |
| `2026.13.1`      | Stay on an exact release until you choose to upgrade         |
| `edge`           | Run the latest unreleased changes from `master`              |
| `preview-<name>` | Try an unmerged feature branch when asked                    |

Back up your data folder before jumping to a new feature release. The release notes will call out any storage changes. See [RELEASING.md](RELEASING.md) for how releases are built.

## Environment variables

| Variable         | Default              | What it does                                            |
| ---------------- | -------------------- | ------------------------------------------------------- |
| `PUID`           | `1000`               | User ID Horizon Lounge runs as.                         |
| `PGID`           | `1000`               | Group ID Horizon Lounge runs as.                        |
| `UMASK`          | unset                | File permission mask for new files (for example `002`). |
| `THELOUNGE_HOME` | `/var/opt/thelounge` | Where data lives inside the container.                  |

`PUID` and `PGID` can be any numbers and only apply when the container starts as root (not when you set Docker's `user:` option).

When `PUID` or `PGID` is set and your data folder belongs to another user, the container fixes ownership once on startup and logs that it did so. Later starts only check the top folder so big histories don't slow down boot, and symlinks outside the folder are never followed.

### Using `/config` instead of `/var/opt/thelounge`

If you leave `THELOUNGE_HOME` unset, `/var/opt/thelounge` is empty, and `/config` already has data, the container automatically uses `/config` and logs a note. If both folders have data, `/var/opt/thelounge` wins. Setting `THELOUNGE_HOME=/config` explicitly is recommended if your mount is at `/config`.

## Common Compose setups

### Fresh install

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    volumes:
      - ./thelounge:/var/opt/thelounge
    ports:
      - "9000:9000"
    restart: unless-stopped
```

Then add a user:

```bash
docker compose exec thelounge thelounge add <name>
```

### LinuxServer.io / `/config` style (`PUID` & `PGID`)

Keep your existing `/config` mount and `PUID`/`PGID` (`911:911` if you never set them), and add `THELOUNGE_HOME=/config`:

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    environment:
      - PUID=1000
      - PGID=1000
      - THELOUNGE_HOME=/config
      - TZ=Etc/UTC
    volumes:
      - /path/to/thelounge/config:/config
    ports:
      - "9000:9000"
    restart: unless-stopped
```

### Unraid (`nobody:users`, 99:100)

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    environment:
      - PUID=99
      - PGID=100
      - UMASK=002
    volumes:
      - /mnt/user/appdata/thelounge:/var/opt/thelounge
    ports:
      - "9000:9000"
    restart: unless-stopped
```

## Running locked-down (non-root)

Setting `user:` (or `docker run --user`) starts Horizon Lounge directly as that user without ever running as root. Your data folder just needs to already be writable by that UID/GID (`PUID`/`PGID` are ignored):

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    user: "1000:1000" # owner of ./thelounge
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    volumes:
      - ./thelounge:/var/opt/thelounge
    ports:
      - "9000:9000"
    restart: unless-stopped
```

A read-only root filesystem works in every mode, because Horizon Lounge only writes inside its data folder.

- **If you use `PUID`/`PGID` as root**: Docker's default capabilities (`SETUID`, `SETGID`, plus `CHOWN` on the first ownership change) are all that's needed.
- **Kubernetes & OpenShift**: Run as non-root (`runAsUser` or OpenShift's assigned UID). The built-in data folder is group-0 writable; with a persistent volume, set `fsGroup` or match ownership to that UID.

## Running CLI commands

`docker compose exec` runs `thelounge` as the same user as the server, so newly created files keep the right owner:

```bash
docker compose exec thelounge thelounge add <name>
docker compose exec thelounge thelounge reset <name>
docker compose exec thelounge thelounge list
docker compose exec thelounge thelounge storage vacuum
```

You can also run one-off commands with `docker compose run --rm`:

```bash
docker run --rm ghcr.io/fhori/thelounge:latest --version
docker compose run --rm thelounge add <name>
```

### Managing packages

Themes and packages are kept in the data folder, so they stay when you update the image. Restart afterwards to load them:

```bash
docker compose exec thelounge thelounge install <package>
docker compose restart thelounge
```

See [Themes & packages](/settings/server#themes-packages) for what you can install.

## Stopping cleanly

`docker stop` sends `SIGTERM`. Horizon Lounge disconnects cleanly from IRC and exits, usually within a second (up to 3 seconds if browsers are still open).
