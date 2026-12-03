# Migrating to Horizon Lounge

Moving over from another The Lounge image keeps all of your settings, users, and message history. The only differences are where the data folder sits inside the container and which user owns it.

|                          | LinuxServer.io / `cmd430`                                           | Official image        | Horizon Lounge                                                    |
| ------------------------ | ------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------- |
| Image                    | `lscr.io/linuxserver/thelounge` / `ghcr.io/cmd430/docker-thelounge` | `thelounge/thelounge` | `ghcr.io/fhori/thelounge`                                         |
| Data folder in container | `/config`                                                           | `/var/opt/thelounge`  | `/var/opt/thelounge` (or `/config` with `THELOUNGE_HOME=/config`) |
| Runs as                  | `PUID:PGID` (default `911:911`)                                     | `1000` (`node`)       | `PUID:PGID` (default `1000:1000`), or `user:`                     |
| Port                     | `9000`                                                              | `9000`                | `9000`                                                            |

::: warning Seeing an empty instance after switching?
Your data isn't gone. This usually means your old files are in `/config` while `/var/opt/thelounge` already had something in it. Add `THELOUNGE_HOME=/config` (see Option A below) and restart.
:::

## Before you switch

1. **Stop the old container** (don't add `-v`, which deletes named volumes):

   ```bash
   docker compose down
   ```

2. **Back up your data folder**:

   ```bash
   sudo cp -a /path/to/thelounge /path/to/thelounge.backup
   ```

   On first start, Horizon Lounge upgrades each user's SQLite database to add full-text search and faster history indexes. Other builds of The Lounge can't read an upgraded database directly, so if you ever switch back, run `thelounge storage downgrade` first (below) or restore your backup.

   ::: info Going back to another build later
   Stop Horizon Lounge and run a one-off downgrade for the build you're moving back to (`stock` for 4.5/official, `stock-4.6` for 4.6, or `tetra` for 4.4 / `cmd430`):

   ```bash
   docker compose run --rm thelounge storage downgrade stock
   ```

   All of your message history stays intact; only Horizon Lounge extras (like the search index) are removed. Still keep a backup just in case.
   :::

3. **Check who owns your files** if you used custom `PUID`/`PGID`:

   ```bash
   stat -c '%u:%g' /path/to/thelounge/config.js
   ```

## Option A: From LinuxServer.io or `cmd430`

Keep your `/config` volume and your existing `PUID`/`PGID` (`911:911` if you never set them), swap the image, and add `THELOUNGE_HOME=/config`:

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    environment:
      - PUID=1000 # match your old PUID:PGID (or 911 if unset)
      - PGID=1000
      - THELOUNGE_HOME=/config
      - TZ=Etc/UTC
    volumes:
      - /path/to/thelounge/config:/config
    ports:
      - "9000:9000"
    restart: unless-stopped
```

- **Prefer non-root (`user:`)?** Replace `PUID`/`PGID` with `user: "1000:1000"` matching the `stat` output from step 3.
- **Prefer not to set `THELOUNGE_HOME`?** Mount `/path/to/thelounge/config:/var/opt/thelounge` instead.

## Option B: From the official image (`thelounge/thelounge`)

The official image already uses `/var/opt/thelounge` and UID `1000`, so you usually only need to change the `image:` line:

```yaml
services:
  thelounge:
    image: ghcr.io/fhori/thelounge:latest
    volumes:
      - /path/to/thelounge:/var/opt/thelounge
    ports:
      - "9000:9000"
    restart: unless-stopped
```

- **Coming from The Lounge 4.6?** Your history upgrades cleanly and keeps 4.6 reply message IDs. Any stock-only config keys log a harmless `Unknown key` warning and are ignored.

## Start up & check the logs

```bash
docker compose pull
docker compose up -d
docker compose logs -f thelounge
```

What you should see on first start:

- **Your existing config loaded**: `Configuration file: /config/config.js` (Option A) or `/var/opt/thelounge/config.js` (Option B). If it says `Configuration file created`, stop and double-check your volume path or `THELOUNGE_HOME`.
- **Database upgrade**: A one-time migration message for each user.

You can connect and chat right away while the search index builds in the background (progress shows in the logs and resumes cleanly if you restart).

## Troubleshooting

- **Empty instance or setup screen**: Horizon Lounge isn't looking at your old folder. Double-check the right side of your `volumes:` mapping and `THELOUNGE_HOME=/config` for Option A.
- **No message history and `Migration failed` in logs**: Pull the latest image (`docker compose pull`) and restart. Failed migrations roll back automatically without touching your data.
