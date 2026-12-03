# Server configuration (`config.js`)

Server-wide settings live in `${THELOUNGE_HOME}/config.js` (created automatically on first start). Edit the file and restart Horizon Lounge to apply changes.

## Server & reverse proxy

| Key             | Default                                                            | What it does                                                                                                                                                |
| --------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public`        | `false`                                                            | `false` requires user accounts and keeps IRC connections and scrollback alive between visits. `true` disables login and discards sessions on disconnect.    |
| `host`          | `undefined`                                                        | Listen address (`"127.0.0.1"` for local-only, `"unix:/path/to/app.sock"` for a UNIX socket, or `undefined` for all interfaces).                             |
| `port`          | `9000`                                                             | Port for the web UI and WebSocket server.                                                                                                                   |
| `bind`          | `undefined`                                                        | Outgoing local IP address for IRC connections.                                                                                                              |
| `reverseProxy`  | `false`                                                            | Set to `true` behind nginx/Caddy/Traefik so `X-Forwarded-For` is honored.                                                                                   |
| `loginThrottle` | `{ enable: true, ipAttempts: 5, userAttempts: 10, maxDelay: 900 }` | Exponential backoff for repeated failed password sign-ins per IP (/64 for IPv6) and per username, up to `maxDelay` seconds. Set `enable: false` to disable. |
| `transports`    | `["polling", "websocket"]`                                         | Socket.IO transports exposed to clients.                                                                                                                    |
| `https`         | `{ enable: false, ... }`                                           | Built-in TLS termination (`enable`, `key`, `certificate`, `ca`). Prefer a reverse proxy in production.                                                      |

## Message storage & retention

| Key                            | Default              | What it does                                                                                                                             |
| ------------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `maxHistory`                   | `10000`              | Maximum lines kept in memory per channel (`-1` keeps unlimited lines in memory).                                                         |
| `messageStorage`               | `["sqlite", "text"]` | Storage backends (`sqlite` for persistent history and FTS search, `text` for flat logs, or `[]` to disable).                             |
| `storagePolicy.enabled`        | `false`              | Enable periodic cleanup of old SQLite records.                                                                                           |
| `storagePolicy.maxAgeDays`     | `7`                  | Age in days before eligible messages are pruned.                                                                                         |
| `storagePolicy.deletionPolicy` | `"statusOnly"`       | `"statusOnly"` deletes joins/parts/quits/modes while keeping chat messages; `"everything"` deletes all messages older than `maxAgeDays`. |

```js
storagePolicy: {
	enabled: true,
	maxAgeDays: 30,
	deletionPolicy: "statusOnly",
}
```

## Link previews

Link previews are enabled by default for new installs (`prefetch: true`, `prefetchStorage: true`). Existing installs keep their current setting.

| Key                     | Default | What it does                                                                                                                     |
| ----------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `prefetch`              | `true`  | Fetch titles, descriptions, and thumbnails for URLs shared in chat.                                                              |
| `disableMediaPreview`   | `false` | Block direct browser requests to third-party image/video hosts unless proxied via `prefetchStorage`.                             |
| `prefetchStorage`       | `true`  | Proxy and cache fetched images under `${THELOUNGE_HOME}/storage`.                                                                |
| `prefetchMaxImageSize`  | `2048`  | Maximum image size in KB (`2048` = 2 MB).                                                                                        |
| `prefetchMaxSearchSize` | `50`    | Maximum HTML head response size in KB when reading Open Graph tags.                                                              |
| `prefetchTimeout`       | `5000`  | Timeout in milliseconds for outbound preview fetches.                                                                            |
| `youtubeEmbed`          | `true`  | Let users play YouTube videos inline in previews (`youtube-nocookie.com`). Pressing play sends the user's IP address to YouTube. |

## GIF search (`gifs`)

Searches for the GIF picker go through the server; browsers load the GIF images from the provider. The picker is off until a user turns it on in Settings → Input and typing. Users can also turn on a **Sticker picker**, with stickers from the same provider as their GIFs. With `fileUpload` on, users can also choose **Rehost GIFs**: the server downloads a picked GIF from the provider and the browser uploads it to the user's file host, so the link sent is theirs.

| Key        | Default   | What it does                                                                                                                                      |
| ---------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enable`   | `true`    | Offer the GIF picker.                                                                                                                             |
| `provider` | `"giphy"` | Default provider (`"giphy"`, `"tenor"` or `"klipy"`). Users can pick any provider that has a key.                                                 |
| `giphyKey` | built in  | Giphy API key.                                                                                                                                    |
| `tenorKey` | built in  | Tenor API key. `AIza…` keys use Tenor's v2 API, older keys its v1 API.                                                                            |
| `klipyKey` | built in  | KLIPY API key. The built-in one is a shared test key limited to about 100 searches a minute: get your own at partner.klipy.com for higher limits. |
| `rating`   | `"pg-13"` | Most mature content allowed: `"g"`, `"pg"`, `"pg-13"` or `"r"`.                                                                                   |

## Netsplit collapsing (`massEventDetection`)

`massEventDetection` buffers rapid join, part, quit, or mode floods and collapses them into a single summary line in chat while still writing individual events to storage.

| Key                 | Default  | What it does                                                              |
| ------------------- | -------- | ------------------------------------------------------------------------- |
| `enable`            | `true`   | Turn mass-event aggregation on or off.                                    |
| `threshold`         | `10`     | Number of status events within `windowMs` needed to enter collapsed mode. |
| `windowMs`          | `10000`  | Sliding window in milliseconds (`10s`).                                   |
| `cooldownMs`        | `10000`  | Quiet period in milliseconds before leaving collapsed mode.               |
| `maxDurationMs`     | `300000` | Maximum length of a single collapsed burst (`5m`).                        |
| `refreshNamesAfter` | `true`   | Send `NAMES` once the burst settles so the user list stays accurate.      |

## Other server defaults

- **`theme`**: Default theme package name for new users (`"default"`, `"morning"`, `"horizon"`, `"xseek"`, `"midnight"`, `"graphite"`, `"daylight"`, or an installed theme package). Plugins and themes built for The Lounge 4.x are also supported.
- **`defaults`**: Default network fields prefilled in the **Connect** window (`name`, `host`, `port`, `password`, `tls`, `rejectUnauthorized`, `nick`, `username`, `realname`, `join`, `leaveMessage`).
- **`lockNetwork`**: Set to `true` to lock users to the server's `defaults` network.
- **`leaveMessage`**: Default quit/part message when a user doesn't provide one (defaults to `"Horizon Lounge"`).
- **`useHexIp`**: Encode client IPv4 addresses as hex in the IRC `username` field.

## Authentication, ident & debugging

| Key                  | Default                        | What it does                                                                                                                                                      |
| -------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webirc`             | `null`                         | Map of IRC hostnames to WEBIRC passwords (or `(webircObj, network) => webircObj` functions) to forward real client host/IP to trusted IRC servers.                |
| `identd`             | `{ enable: false, port: 113 }` | Run a built-in identd daemon on the configured port.                                                                                                              |
| `oidentd`            | `null`                         | Path to an `oidentd` configuration file to integrate with an external oidentd daemon.                                                                             |
| `ldap`               | `{ enable: false, ... }`       | LDAP authentication for private mode (`enable`, `url`, `tlsOptions`, `primaryKey`, `baseDN`, or `searchDN` with `rootDN`/`rootPassword`/`filter`/`base`/`scope`). |
| `debug.logs`         | `false`                        | Enable extra server debug logging.                                                                                                                                |
| `debug.ircFramework` | `false`                        | Enable debug logging from `irc-framework`.                                                                                                                        |
| `debug.raw`          | `false`                        | Log raw IRC protocol lines into each server's lobby window in the client.                                                                                         |

See also [File uploads](/settings/uploads) for `fileUpload`, `allowFileUploadBackendSelection`, and `maskFileHost`, and [Trackers & shoutbox](/settings/trackers) for `trackers`.
