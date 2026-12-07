# Server configuration (`config.js`)

Server-wide settings live in `${THELOUNGE_HOME}/config.js`, created automatically on first start. The defaults work out of the box for most setups. Most changes apply while the server runs, see [Reloading](#reloading).

::: tip Most common changes
Running behind nginx, Caddy, or Traefik? Set `reverseProxy: true`. Want to change the default look for new users? Set `theme: "horizon"`. Want file uploads? See [File uploads](/settings/uploads).
:::

## Reloading

Horizon Lounge reloads `config.js` when the file is saved, or when the process gets `SIGHUP` (`kill -HUP <pid>`). The new values apply to open sessions without a restart. If the file has an error, the running config stays in place and the error is logged. Options given on the command line with `-c` still take precedence over the file.

These settings only change on restart. A reload that changes one logs a warning and keeps the running value: `public`, `host`, `port`, `bind`, `reverseProxy`, `https`, `transports`, `lockNetwork`, `messageStorage`, `fileUpload.enable`, `identd`, `oidentd`, `ldap`.

Some live settings apply to what happens next rather than what already exists: `defaults`, `useHexIp`, `webirc` and `debug.ircFramework`/`debug.raw` apply to new IRC connections, and `maxHistory` to new messages.

## Server & network

| Key            | Default                    | What it does                                                                                                                 |
| -------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `public`       | `false`                    | `false` requires accounts and keeps IRC connections and history alive. `true` disables login and drops sessions when closed. |
| `host`         | `undefined`                | Address to listen on (`"127.0.0.1"` for local-only, `"unix:/path/to/app.sock"` for a socket, or `undefined` for all).        |
| `port`         | `9000`                     | Port for the web UI.                                                                                                         |
| `bind`         | `undefined`                | Local IP address to use for outgoing IRC connections.                                                                        |
| `reverseProxy` | `false`                    | Set to `true` behind a reverse proxy (nginx, Caddy, Traefik) so client IPs are read correctly.                               |
| `https`        | `{ enable: false, ... }`   | Built-in HTTPS (`enable`, `key`, `certificate`, `ca`). A reverse proxy is usually easier in production.                      |
| `transports`   | `["polling", "websocket"]` | Connection methods used by the web UI (rarely needs changing).                                                               |

### Login throttling (`loginThrottle`)

Slows down repeated wrong passwords per IP address and per username so accounts cannot be brute-forced. Already signed-in sessions are not affected.

| Key            | Default | What it does                                          |
| -------------- | ------- | ----------------------------------------------------- |
| `enable`       | `true`  | Set to `false` to turn login throttling off.          |
| `ipAttempts`   | `5`     | Free failed tries per IP before delays kick in.       |
| `userAttempts` | `10`    | Free failed tries per username before delays kick in. |
| `maxDelay`     | `900`   | Longest wait between tries, in seconds (15 minutes).  |

### Passkeys (`passkeys`)

Users can add passkeys under **Settings → Account** and then sign in with **Sign in with passkey** instead of typing a name and password. Password sign-in keeps working. Passkeys are not available in public mode.

| Key       | Default | What it does                                                                                                     |
| --------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `enable`  | `true`  | Set to `false` to turn passkeys off. Saved passkeys stay in the user files but can't be used.                    |
| `require` | `false` | Ask for a passkey after the password. Users without one add one right after their password.                      |
| `origin`  | `""`    | The address users open, like `"https://irc.example.com"`. Empty takes it from each request.                      |
| `rpId`    | `""`    | The domain passkeys belong to. Empty uses the host name of the origin. Changing it breaks the existing passkeys. |

Browsers only offer passkeys on HTTPS, or on `http://localhost`. Behind a reverse proxy, set `reverseProxy: true` and make the proxy pass `Host` (or `X-Forwarded-Host`) and `X-Forwarded-Proto`, or set `origin` to the public address. If Horizon Lounge is reachable under more than one address, set `origin`: a passkey only works on the address it was added on.

### Passkeys only, or password and passkey

- **Password and passkey**: set `passkeys.require: true`. After a correct password, the sign-in page asks for one of the user's passkeys. Users who don't have one yet are asked to add one before they get in. **Sign in with passkey** still works on its own, since a passkey already needs the device's PIN, fingerprint or face. Sessions that were signed in before you turned this on stay signed in; revoke them under **Settings → Account → Sessions** if needed.
- **Passkeys only**: set `passwordSignIn: false` (a top-level key). The username and password form is hidden and password sign-ins are refused. Make sure users have added a passkey first. With passwords off, adding another passkey asks the user to confirm with one they already have, and the last passkey can't be removed. If passkeys are off as well, Horizon Lounge logs a warning and keeps password sign-in on.

Passkeys are kept in each user's file in `${THELOUNGE_HOME}/users/` next to the password hash. Only the public key is stored. Adding a passkey asks for the current password, and a passkey must be unlocked with the device's PIN, fingerprint or face (user verification), so it counts as a full sign-in on its own. Failed passkey sign-ins count towards the per-IP limit in `loginThrottle`.

## Message history & cleanup

| Key                            | Default              | What it does                                                                                                           |
| ------------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `maxHistory`                   | `10000`              | How many recent lines stay in memory per channel (`-1` for unlimited).                                                 |
| `messageStorage`               | `["sqlite", "text"]` | Where messages are saved: `"sqlite"` for searchable history, `"text"` for plain log files, or `[]` to disable.         |
| `storagePolicy.enabled`        | `false`              | Automatically delete old messages from SQLite on a schedule.                                                           |
| `storagePolicy.maxAgeDays`     | `7`                  | How many days to keep messages before deleting them.                                                                   |
| `storagePolicy.deletionPolicy` | `"statusOnly"`       | `"statusOnly"` removes joins/parts/quits/modes and keeps chat; `"everything"` removes all messages past the age limit. |

```js
storagePolicy: {
	enabled: true,
	maxAgeDays: 30,
	deletionPolicy: "statusOnly",
}
```

## Link previews

Link previews are **on by default** for new installs (`prefetch: true`, `prefetchStorage: true`). Existing installs keep their current setting.

| Key                     | Default | What it does                                                                                                                          |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `prefetch`              | `true`  | Fetch titles, descriptions, and thumbnails for links posted in chat.                                                                  |
| `prefetchStorage`       | `true`  | Download and serve preview images from your server (`${THELOUNGE_HOME}/storage`) instead of hotlinking.                               |
| `disableMediaPreview`   | `false` | Stop browsers from loading images/videos directly from third-party hosts (proxied images still work).                                 |
| `prefetchMaxImageSize`  | `2048`  | Largest image to preview, in KB (`2048` = 2 MB).                                                                                      |
| `prefetchMaxSearchSize` | `50`    | Maximum page head size to read for titles and thumbnails, in KB.                                                                      |
| `prefetchTimeout`       | `5000`  | How long to wait before giving up on a slow link, in milliseconds (5 seconds).                                                        |
| `prefetchBlocklist`     | empty   | Links that never get a preview, for every user: `{domains: [...], nicks: [...]}`. Domains include subdomains; nicks take `*` and `?`. |
| `youtubeEmbed`          | `true`  | Allow playing YouTube videos inline (`youtube-nocookie.com`). Pressing play sends the user's IP to YouTube.                           |

## GIF search (`gifs`)

GIF searches run through your server so users can browse GIFs and stickers when they enable pickers in **Settings → Input and typing**. With `fileUpload` on, users can also turn on **Rehost GIFs** to upload picked GIFs to their own file host.

| Key        | Default   | What it does                                                                                                      |
| ---------- | --------- | ----------------------------------------------------------------------------------------------------------------- |
| `enable`   | `true`    | Make the GIF picker available to users.                                                                           |
| `provider` | `"giphy"` | Default search provider: `"giphy"`, `"tenor"`, or `"klipy"`. Users can switch among any that have a key.          |
| `giphyKey` | built in  | Your own Giphy API key, if you don't want to use the built-in one.                                                |
| `tenorKey` | built in  | Your own Tenor API key (`AIza…` keys use Tenor v2; older keys use v1).                                            |
| `klipyKey` | built in  | Your own KLIPY API key. The built-in test key is shared (~100 searches/min); get your own at `partner.klipy.com`. |
| `rating`   | `"pg-13"` | Content filter: `"g"`, `"pg"`, `"pg-13"`, or `"r"`.                                                               |

## Collapsing netsplits (`massEventDetection`)

When a netsplit or mass reconnect floods a channel with joins, parts, quits, or mode changes, Horizon Lounge collapses them into one summary line while still saving the individual events to history.

| Key                 | Default  | What it does                                                                 |
| ------------------- | -------- | ---------------------------------------------------------------------------- |
| `enable`            | `true`   | Turn netsplit collapsing on or off.                                          |
| `threshold`         | `10`     | How many status events in `windowMs` before collapsing starts.               |
| `windowMs`          | `10000`  | Time window to count events in, in milliseconds (10 seconds).                |
| `cooldownMs`        | `10000`  | Quiet time before returning to normal display, in milliseconds (10 seconds). |
| `maxDurationMs`     | `300000` | Maximum length of one collapsed burst, in milliseconds (5 minutes).          |
| `refreshNamesAfter` | `true`   | Refresh the channel user list once the burst settles.                        |

## Defaults for new users & networks

- **`theme`**: Default theme for new users: `"default"`, `"morning"`, `"horizon"`, `"xseek"`, `"midnight"`, `"graphite"`, `"daylight"`, or any installed theme package. Plugins and themes built for The Lounge 4.x also work.
- **`defaults`**: Prefilled fields in the **Connect** form (`name`, `host`, `port`, `password`, `tls`, `rejectUnauthorized`, `nick`, `username`, `realname`, `join`, `leaveMessage`).
- **`lockNetwork`**: Set to `true` to lock users to the server's `defaults` network and hide host/port fields.
- **`leaveMessage`**: Default quit/part message when a user leaves it blank (defaults to `"Horizon Lounge"`).
- **`useHexIp`**: Encode client IPv4 addresses as hex in the IRC username (for networks that expect it).

## Advanced: ident, WEBIRC, LDAP & debugging

Most home and private setups never need these, but they are available in `config.js` (with full inline examples in [`defaults/config.js`](https://github.com/fHori/thelounge/blob/master/defaults/config.js)):

| Key                  | Default                        | What it does                                                                              |
| -------------------- | ------------------------------ | ----------------------------------------------------------------------------------------- |
| `webirc`             | `null`                         | Pass real user IPs to trusted IRC networks using WEBIRC passwords or custom functions.    |
| `identd`             | `{ enable: false, port: 113 }` | Run a built-in ident daemon on the given port.                                            |
| `oidentd`            | `null`                         | Path to an external `oidentd` config file.                                                |
| `ldap`               | `{ enable: false, ... }`       | Sign users in against an LDAP directory in private mode (`url`, `baseDN`, or `searchDN`). |
| `debug.logs`         | `false`                        | Print extra server debug logs.                                                            |
| `debug.ircFramework` | `false`                        | Print debug logs from the underlying IRC library (`irc-framework`).                       |
| `debug.raw`          | `false`                        | Show raw IRC protocol lines in each network's lobby window.                               |

See also [File uploads](/settings/uploads) for `fileUpload`, `allowFileUploadBackendSelection`, and `maskFileHost`, and [Trackers & shoutbox](/settings/trackers) for `trackers`.
