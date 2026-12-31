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

| Key            | Default                    | What it does                                                                                                                               |
| -------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `public`       | `false`                    | `false` requires accounts and keeps IRC connections and history alive. `true` disables login and drops sessions when closed.               |
| `host`         | `undefined`                | Address to listen on (`"127.0.0.1"` for local-only, `"unix:/path/to/app.sock"` for a socket, or `undefined` for all).                      |
| `port`         | `9000`                     | Port for the web UI.                                                                                                                       |
| `bind`         | `undefined`                | Local IP address to use for outgoing IRC connections.                                                                                      |
| `reverseProxy` | `false`                    | Set to `true` behind a reverse proxy (nginx, Caddy, Traefik) so client IPs are read correctly. The last `X-Forwarded-For` address is used. |
| `https`        | `{ enable: false, ... }`   | Built-in HTTPS (`enable`, `key`, `certificate`, `ca`). A reverse proxy is usually easier in production.                                    |
| `transports`   | `["polling", "websocket"]` | Connection methods used by the web UI (rarely needs changing).                                                                             |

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
- **Passkeys only**: set `passwordSignIn: false` (a top-level key). The username and password form is hidden and password sign-ins are refused. Make sure users have added a passkey first. With passwords off, adding or removing a passkey asks the user to confirm with one they already have, and the last passkey can't be removed. With [single sign-on](#single-sign-on-oidc) on as well, users can sign in with either, and users linked to the provider may remove all their passkeys. If neither passkeys nor single sign-on are on, Horizon Lounge logs a warning and keeps password sign-in on.

Passkeys are kept in each user's file in `${THELOUNGE_HOME}/users/` next to the password hash. Only the public key is stored. Adding or removing a passkey asks for the current password, and a passkey must be unlocked with the device's PIN, fingerprint or face (user verification), so it counts as a full sign-in on its own. Failed passkey sign-ins count towards the per-IP limit in `loginThrottle`.

### Single sign-on (`oidc`)

Adds a **Sign in with …** button that signs users in through an OpenID Connect provider such as Authentik, Authelia or Keycloak. It uses the authorization code flow with PKCE. Local and LDAP users keep signing in as before. Not available in public mode.

| Key             | Default                  | What it does                                                                                        |
| --------------- | ------------------------ | --------------------------------------------------------------------------------------------------- |
| `enable`        | `false`                  | Set to `true` to turn OIDC sign-in on.                                                              |
| `name`          | `"SSO"`                  | Shown on the button.                                                                                |
| `issuer`        | `""`                     | The provider's issuer URL (see below).                                                              |
| `clientId`      | `""`                     | Client ID from the provider.                                                                        |
| `clientSecret`  | `""`                     | Client secret from the provider. Leave empty for a public client.                                   |
| `scopes`        | `"openid profile email"` | Requested scopes. Must include `openid`.                                                            |
| `usernameClaim` | `"preferred_username"`   | Claim used as the username. Letters, digits, `.`, `_` and `-` only.                                 |
| `createUsers`   | `false`                  | `true` creates an account for anyone the provider lets in. `false` needs the user to exist already. |
| `linkExisting`  | `false`                  | `true` links an existing account to the provider user with the same username (see below).           |
| `groupsClaim`   | `"groups"`               | Claim that lists the user's groups.                                                                 |
| `allowedGroups` | `[]`                     | When not empty, only members of one of these groups may sign in.                                    |
| `redirectUri`   | `""`                     | Empty builds it from each request. Set it when running under a sub-path.                            |

Register Horizon Lounge at the provider as a confidential web application with the redirect URI `https://<your address>/auth/oidc/callback`. Behind a reverse proxy, set `reverseProxy: true` so the redirect URI uses the public address, or set `redirectUri`.

How it works:

- The first time someone signs in, their user file is linked to their provider account (issuer and subject). After that, only that provider account can sign in to it, even if a username is renamed or reused at the provider.
- Signed-in users can link their account under **Settings → Account → Single sign-on**, whatever their username at the provider. Linking asks for their password (or a passkey, with passwords off). They can unlink there too, as long as they still have a password or passkey to sign in with.
- An OIDC sign-in goes to the account linked to that provider account first. Only when there is none does the username count.
- An existing local or LDAP user is only linked with `linkExisting: true`: then the provider user with the same username is linked on their first OIDC sign-in, and the local user can still use their password. Turn it on only if users can't choose or change that username at the provider, since whoever has it there gets the account.
- Users created by OIDC have no password. They can still add passkeys, without being asked for a password.
- `passkeys.require` doesn't apply to OIDC sign-ins: the provider handles its own factors. To allow only single sign-on, set `passwordSignIn: false` and `passkeys.enable: false`.
- The provider's tokens are not stored. Horizon Lounge only reads the claims at sign-in and then uses its own session, which you can revoke under **Settings → Account → Sessions**.

#### Pocket ID

1. Under **OIDC Clients**, add a client. Set the callback URL to `https://irc.example.com/auth/oidc/callback` and leave **Public client** off. **PKCE** can be on or off: Horizon Lounge always uses it.
2. Copy the client ID and secret.
3. Set `issuer` to your Pocket ID address (for example `https://id.example.com`), `name` to `"Pocket ID"`, and `scopes` to `"openid profile email groups"`.
4. To limit access, create a user group (its **name**, not the friendly name, goes in `allowedGroups`), add the users, and optionally restrict the client to that group in Pocket ID too.

Pocket ID only signs people in with passkeys, so `passwordSignIn: false` with `passkeys.enable: false` makes Pocket ID the only way in.

#### Authentik

1. Create an **OAuth2/OpenID Provider**: client type **Confidential**, redirect URI `https://irc.example.com/auth/oidc/callback`, scopes `openid`, `profile`, `email`.
2. Create an **Application** that uses it, with slug `lounge`.
3. Set `issuer` to `https://auth.example.com/application/o/lounge/` and copy the client ID and secret.
4. To limit access by group, add the scope mapping that returns `groups` (included by default as `profile`), and set `allowedGroups`.

#### Authelia

Add a client under `identity_providers.oidc.clients`:

```yaml
- client_id: lounge
  client_name: Horizon Lounge
  client_secret: "$pbkdf2-sha512$..." # hash of the secret you put in config.js
  authorization_policy: two_factor
  require_pkce: true
  pkce_challenge_method: S256
  redirect_uris:
    - https://irc.example.com/auth/oidc/callback
  scopes: [openid, profile, email, groups]
  token_endpoint_auth_method: client_secret_basic
```

Set `issuer` to your Authelia address (for example `https://auth.example.com`) and add `groups` to `scopes` if you use `allowedGroups`. Authelia puts `preferred_username` and `groups` in the userinfo response; Horizon Lounge reads them from there when the ID token leaves them out.

#### Keycloak

1. In your realm, create a client with **Client authentication** on and **Standard flow** on. Set **Valid redirect URIs** to `https://irc.example.com/auth/oidc/callback`, and under **Advanced** set **PKCE method** to `S256`.
2. Copy the secret from the **Credentials** tab.
3. Set `issuer` to `https://auth.example.com/realms/<realm>`.
4. For `allowedGroups`, add a **Group Membership** mapper to the client's dedicated scope with token claim name `groups`. Group names work with or without the leading `/` of full paths.

## Message history & cleanup

| Key                            | Default              | What it does                                                                                                                                                                                                |
| ------------------------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxHistory`                   | `10000`              | How many recent lines stay in memory per channel (`-1` for unlimited).                                                                                                                                      |
| `messageStorage`               | `["sqlite", "text"]` | Where messages are saved: `"sqlite"` for searchable history, `"text"` for plain log files, or `[]` to disable.                                                                                              |
| `searchIndex`                  | `true`               | Keep a search index next to the messages (about 20% of their size). `false` saves the space and makes searches on large histories slower. Run `thelounge storage vacuum` afterwards to free the disk space. |
| `storagePolicy.enabled`        | `false`              | Automatically delete old messages from SQLite on a schedule.                                                                                                                                                |
| `storagePolicy.maxAgeDays`     | `7`                  | How many days to keep messages before deleting them.                                                                                                                                                        |
| `storagePolicy.deletionPolicy` | `"statusOnly"`       | `"statusOnly"` removes joins/parts/quits/modes and keeps chat; `"everything"` removes all messages past the age limit.                                                                                      |

```js
storagePolicy: {
	enabled: true,
	maxAgeDays: 30,
	deletionPolicy: "statusOnly",
}
```

## Link previews

Link previews are **on by default** for new installs (`prefetch: true`, `prefetchStorage: true`). Existing installs keep their current setting.

| Key                       | Default | What it does                                                                                                                          |
| ------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `prefetch`                | `true`  | Fetch titles, descriptions, and thumbnails for links posted in chat.                                                                  |
| `prefetchStorage`         | `true`  | Download and serve preview images from your server (`${THELOUNGE_HOME}/storage`) instead of hotlinking.                               |
| `disableMediaPreview`     | `false` | Stop browsers from loading images/videos directly from third-party hosts (proxied images still work).                                 |
| `prefetchMaxImageSize`    | `2048`  | Largest image to preview, in KB (`2048` = 2 MB). Avatars set on IRC have their own limit, 3 MB.                                       |
| `prefetchMaxSearchSize`   | `50`    | Maximum page head size to read for titles and thumbnails, in KB.                                                                      |
| `prefetchTimeout`         | `5000`  | How long to wait before giving up on a slow link, in milliseconds (5 seconds).                                                        |
| `prefetchAllowPrivateIPs` | `false` | Also preview links to loopback, private and other non-public addresses. Only for instances where every user is trusted.               |
| `prefetchBlocklist`       | empty   | Links that never get a preview, for every user: `{domains: [...], nicks: [...]}`. Domains include subdomains; nicks take `*` and `?`. |
| `youtubeEmbed`            | `true`  | Allow playing YouTube videos inline (`youtube-nocookie.com`). Pressing play sends the user's IP to YouTube.                           |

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

## Themes & packages

```bash
thelounge install thelounge-theme-example       # from npm
thelounge install github:owner/repo             # latest release, else the default branch
thelounge install github:owner/repo#v1.2.0      # a tag, branch or commit
thelounge outdated                              # check for updates
thelounge upgrade                               # install them
thelounge uninstall thelounge-theme-example
```

Restart Horizon Lounge afterwards. GitHub repositories have to be public.

Packages from GitHub get the latest release, or the newest commit of the default branch when there are no releases. One installed with a branch gets that branch's newest commit, and one installed with a tag or commit stays there until you install it again. The same goes for GitHub packages installed with 2027.1.0-rc.1: install them once more to get updates.

In Docker, see [Docker](/DOCKER#managing-packages).

Packages can run code on the server, with the same access as Horizon Lounge itself, so only install ones you trust. Those made for the [server API](/theme-api/server) need your permission first: you're asked when installing, and `thelounge packages allow <name>`, `deny <name>` and `list` manage it later. Plugins made for The Lounge 4.x run without asking.

- **`packageConfig`**: Settings of installed packages, by package name. Each package documents its own.

```js
packageConfig: {
	"thelounge-tracker-avatars": {ratePerMinute: 5},
},
```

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
