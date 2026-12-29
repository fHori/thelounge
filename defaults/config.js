export default {
	// ## Server settings

	// ### `public`
	//
	// When set to `true`, The Lounge starts in public mode. When set to `false`,
	// it starts in private mode.
	//
	// - A **public server** does not require authentication. Anyone can connect
	//   to IRC networks in this mode. All IRC connections and channel
	//   scrollbacks are lost when a user leaves the client.
	// - A **private server** requires users to log in. Their IRC connections are
	//   kept even when they are not using or logged in to the client. All joined
	//   channels and scrollbacks are available when they come back.
	//
	// This value is set to `false` by default.
	public: false,

	// ### `host`
	//
	// IP address or hostname for the web server to listen to. For example, set it
	// to `"127.0.0.1"` to accept connections from localhost only.
	//
	// For UNIX domain sockets, use `"unix:/absolute/path/to/file.sock"`.
	//
	// This value is set to `undefined` by default to listen on all interfaces.
	host: undefined,

	// ### `port`
	//
	// Set the port to listen to.
	//
	// This value is set to `9000` by default.
	port: 9000,

	// ### `bind`
	//
	// Set the local IP to bind to for outgoing connections.
	//
	// This value is set to `undefined` by default to let the operating system
	// pick its preferred one.
	bind: undefined,

	// ### `reverseProxy`
	//
	// When set to `true`, The Lounge is marked as served behind a reverse proxy
	// and will honor the `X-Forwarded-For` header. The last address in that
	// header is used, i.e. the one added by the proxy directly in front of
	// The Lounge.
	//
	// This value is set to `false` by default.
	reverseProxy: false,

	// ### `loginThrottle`
	//
	// Slows down repeated failed password sign-ins. Each IP address (IPv6 per
	// /64, the `X-Forwarded-For` address when `reverseProxy` is set) and each
	// username gets a number of free failed attempts. After that, every failure
	// doubles the wait before the next attempt (1, 2, 4… seconds), up to
	// `maxDelay` seconds. A successful sign-in clears the username's count.
	// Sessions that are already signed in are not affected.
	//
	// The available keys for the `loginThrottle` object are:
	//
	// - `enable`: Set to `false` to turn throttling off.
	// - `ipAttempts`: Free failed attempts per IP address.
	// - `userAttempts`: Free failed attempts per username.
	// - `maxDelay`: Longest wait between attempts, in seconds.
	//
	// This value is set to `{enable: true, ipAttempts: 5, userAttempts: 10, maxDelay: 900}` by default.
	loginThrottle: {
		enable: true,
		ipAttempts: 5,
		userAttempts: 10,
		maxDelay: 900,
	},

	// ### `passwordSignIn`
	//
	// Set to `false` to hide the username and password form, so users sign
	// in with passkeys or single sign-on (`oidc`) only. Users need a passkey
	// or a provider account before you turn this off. Ignored (with a
	// warning) when neither is on, since nobody could sign in.
	//
	// This value is set to `true` by default.
	passwordSignIn: true,

	// ### `passkeys`
	//
	// Lets users add passkeys under Settings → Account and sign in with them
	// instead of a password. Browsers only offer passkeys on HTTPS (or
	// `http://localhost`).
	//
	// The available keys for the `passkeys` object are:
	//
	// - `enable`: Set to `false` to turn passkeys off. Passkeys that users
	//   already added stay in their user files but can't be used.
	// - `require`: Set to `true` to ask for a passkey after the password.
	//   Users without one add one right after their password. Signing in
	//   with a passkey alone still works, and existing sessions stay signed in.
	// - `origin`: The address users open in the browser, like
	//   `"https://irc.example.com"`. Leave empty to take it from each request
	//   (the `Host` header, or `X-Forwarded-Host` and `X-Forwarded-Proto` when
	//   `reverseProxy` is on).
	// - `rpId`: The domain passkeys are bound to. Leave empty to use the
	//   host name of the origin. Changing it later makes existing passkeys
	//   stop working.
	//
	// This value is set to `{enable: true, require: false, origin: "", rpId: ""}`
	// by default.
	passkeys: {
		enable: true,
		require: false,
		origin: "",
		rpId: "",
	},

	// ### `oidc`
	//
	// Adds a "Sign in with ..." button that signs users in through an OpenID
	// Connect provider such as Authentik, Authelia or Keycloak. It uses the
	// authorization code flow with PKCE and works next to local and LDAP
	// users. Not available in public mode.
	//
	// Register Horizon Lounge at the provider as a web application with the
	// redirect URI `https://<your address>/auth/oidc/callback`.
	//
	// The available keys for the `oidc` object are:
	oidc: {
		// - `enable`: Set to `true` to turn OIDC sign-in on.
		enable: false,

		// - `name`: Shown on the button, as in "Sign in with SSO".
		name: "SSO",

		// - `issuer`: The provider's issuer URL, for example
		//   `"https://auth.example.com/realms/lounge"` (Keycloak) or
		//   `"https://auth.example.com/application/o/lounge/"` (Authentik).
		issuer: "",

		// - `clientId` and `clientSecret`: From the provider. Leave the secret
		//   empty for a public client.
		clientId: "",
		clientSecret: "",

		// - `scopes`: Requested scopes, separated by spaces. Must include
		//   `openid`. Add `groups` if the provider needs it for `allowedGroups`.
		scopes: "openid profile email",

		// - `usernameClaim`: The claim used as the Horizon Lounge username.
		//   Only letters, digits, `.`, `_` and `-` are accepted.
		usernameClaim: "preferred_username",

		// - `createUsers`: Set to `true` to create an account for anyone the
		//   provider lets in. When `false`, the user must already exist here.
		createUsers: false,

		// - `linkExisting`: Set to `true` to let an account that already exists
		//   here be signed in to by the provider user with the same username.
		//   It is then linked to that provider account. Only turn this on if
		//   users can't choose or change that username at the provider.
		linkExisting: false,

		// - `groupsClaim` and `allowedGroups`: When `allowedGroups` is not
		//   empty, only users with one of these groups in `groupsClaim` may sign
		//   in.
		groupsClaim: "groups",
		allowedGroups: [],

		// - `redirectUri`: Leave empty to build it from each request. Set it
		//   when Horizon Lounge runs under a sub-path, like
		//   `"https://example.com/irc/auth/oidc/callback"`.
		redirectUri: "",
	},

	// ### `maxHistory`
	//
	// Defines the maximum number of history lines that will be kept in memory per
	// channel/query, in order to reduce the memory usage of the server. Setting
	// this to `-1` will keep unlimited amount.
	//
	// This value is set to `10000` by default.
	maxHistory: 10000,

	// ### `https`
	//
	// These settings are used to run The Lounge's web server using encrypted TLS.
	//
	// If you want more control over the webserver,
	// [use a reverse proxy instead](https://thelounge.chat/docs/guides/reverse-proxies).
	//
	// The available keys for the `https` object are:
	//
	// - `enable`: when set to `false`, HTTPS support is disabled
	//    and all other values are ignored.
	// - `key`: Path to the private key file.
	// - `certificate`: Path to the certificate.
	// - `ca`: Path to the CA bundle.
	//
	// The value of `enable` is set to `false` to disable HTTPS by default, in
	// which case the other two string settings are ignored.
	https: {
		enable: false,
		key: "",
		certificate: "",
		ca: "",
	},

	// ## Client settings

	// ### `theme`
	//
	// Set the default theme to serve to new users. They will be able to select a
	// different one in their client settings among those available.
	//
	// The Lounge ships with two themes (`default` and `morning`) and can be
	// extended by installing more themes. Read more about how to manage them
	// [here](https://thelounge.chat/docs/guides/theme-creation).
	//
	// This value needs to be the package name and not the display name. For
	// example, the value for Morning would be `morning`, and the value for
	// Solarized would be `thelounge-theme-solarized`.
	//
	// This value is set to `"default"` by default.
	theme: "default",

	// ### `prefetch`
	//
	// When set to `true`, The Lounge will load thumbnails and site descriptions
	// from URLs posted in channels and private messages.
	//
	// This value is set to `true` by default.
	prefetch: true,

	// ### `disableMediaPreview`
	//
	// When set to `true`, The Lounge will not preview media (images, video and
	// audio) hosted on third-party sites. This ensures the client does not
	// make any requests to external sites. If `prefetchStorage` is enabled,
	// images proxied via the The Lounge will be previewed.
	//
	// This has no effect if `prefetch` is set to `false`.
	//
	// This value is set to `false` by default.
	disableMediaPreview: false,

	// ### `prefetchStorage`

	// When set to `true`, The Lounge will store and proxy prefetched images and
	// thumbnails on the filesystem rather than directly display the content at
	// the original URLs.
	//
	// This option primarily exists to resolve mixed content warnings by not
	// loading images from http hosts. This option does not work for video
	// or audio as The Lounge will only load these from https hosts.
	//
	// If storage is enabled, The Lounge will fetch and store images and thumbnails
	// in the `${THELOUNGE_HOME}/storage` folder.
	//
	// Images are deleted when they are no longer referenced by any message
	// (controlled by `maxHistory`), and the folder is cleaned up when The Lounge
	// restarts.
	//
	// This value is set to `true` by default.
	prefetchStorage: true,

	// ### `prefetchMaxImageSize`
	//
	// When `prefetch` is enabled, images will only be displayed if their file
	// size does not exceed this limit.
	//
	// This value is set to `2048` kilobytes by default.
	prefetchMaxImageSize: 2048,

	// ### prefetchMaxSearchSize
	//
	// This value sets the maximum response size allowed when finding the Open
	// Graph tags for link previews. The entire response is temporarily stored
	// in memory and for some sites like YouTube this can easily exceed 300
	// kilobytes.
	//
	// This value is set to `50` kilobytes by default.
	prefetchMaxSearchSize: 50,

	// ### `prefetchTimeout`
	//
	// When `prefetch` is enabled, this value sets the number of milliseconds
	// before The Lounge gives up attempting to fetch a link. This can be useful
	// if you've increased the `prefetchMaxImageSize`.
	//
	// Take caution, however, that an inordinately large value may lead to
	// performance issues or even a denial of service, since The Lounge will not
	// be able to clean up outgoing connections as quickly. Usually the default
	// value is appropriate, so only change it if necessary.
	//
	// This value is set to `5000` milliseconds by default.
	prefetchTimeout: 5000,

	// ### `prefetchAllowPrivateIPs`
	//
	// When `prefetch` is enabled, The Lounge refuses to fetch links that resolve
	// to loopback, private, link-local or other non-public IP addresses. This
	// stops users from using link previews to read services on the internal
	// network The Lounge runs in.
	//
	// Set this to `true` only if you trust every user of this instance and want
	// previews for links to hosts on your local network.
	//
	// This value is set to `false` by default.
	prefetchAllowPrivateIPs: false,

	// ### `prefetchBlocklist`
	//
	// Links that never get a preview, for every user. `domains` also covers
	// their subdomains; `nicks` skips every link that person sends, and may
	// use `*` and `?` wildcards. Users can add their own in Settings.
	//
	// ```js
	// prefetchBlocklist: {
	//   domains: ["example.com"],
	//   nicks: ["somebot", "spam*"],
	// },
	// ```
	//
	// This value is set to empty lists by default.
	prefetchBlocklist: {
		domains: [],
		nicks: [],
	},

	// ### `youtubeEmbed`
	//
	// When set to `true`, users can play YouTube videos inside link previews
	// (each user can turn this off in their settings). Pressing play loads
	// YouTube's player from `youtube-nocookie.com` in the user's browser, which
	// sends their IP address to YouTube.
	//
	// This has no effect if `prefetch` is `false` or `disableMediaPreview` is
	// `true`.
	//
	// This value is set to `true` by default.
	youtubeEmbed: true,

	// ### `fileUpload`
	//
	// Allow uploading files to the server hosting The Lounge.
	//
	// Files are stored in the `${THELOUNGE_HOME}/uploads` folder. By default they
	// do not expire and are not removed by The Lounge, which may cause issues
	// depending on your hardware, for example in terms of disk usage. Users can
	// opt into auto-deletion (1-7 days) for the local upload backend from their
	// client settings; a background sweep removes expired files hourly.
	//
	// The available keys for the `fileUpload` object are:
	//
	// - `enable`: When set to `true`, files can be uploaded on the client with a
	//   drag-and-drop or using the upload dialog.
	// - `maxFileSize`: When file upload is enabled, users sending files above
	//   this limit will be prompted with an error message in their browser. A value of
	//   `-1` disables the file size limit and allows files of any size. **Use at
	//   your own risk.** This value is set to `10240` kilobytes by default.
	// - `baseUrl`: If you want to change the URL where uploaded files are accessed,
	//   you can set this option to `"https://example.com/folder/"` and the final URL
	//   would look like `"https://example.com/folder/aabbccddeeff1234/name.png"`.
	//   If you use this option, you must have a reverse proxy configured,
	//   to correctly proxy the uploads URLs back to The Lounge.
	//   This value is set to `null` by default.
	fileUpload: {
		enable: false,
		maxFileSize: 10240,
		baseUrl: null,
	},

	// ### `allowFileUploadBackendSelection`
	//
	// Allow changing the backend for uploaded file hosting.
	//
	// This value is set to `true` by default.
	allowFileUploadBackendSelection: true,

	// ### `maskFileHost`
	//
	// Allow masking the file host with the `fileUpload.baseUrl`
	//
	// When set to `true` the host for uploaded files (non local) will be replaced with the
	// `fileUpload.baseUrl` This only useful if you are proxying externally hosted files
	// with a custom URL. You should leave this as `false` unless you know what you are doing.
	//
	// Example:
	//   With `fileUpload.baseUrl` set to `my.custom.url` and using `example.com` file host
	//   `https://img.example.com/QZNFCc.png` becomes `https://my.custom.url/QZNFCc.png`
	//
	// This value is set to `false` by default.
	maskFileHost: false,

	// ### `transports`
	//
	// Set `socket.io` transports.
	//
	// This value is set to `["polling", "websocket"]` by default.
	transports: ["polling", "websocket"],

	// ### `leaveMessage`
	//
	// Set users' default `quit` and `part` messages if they are not providing
	// one.
	//
	// This value is set to `"Horizon Lounge"` by
	// default.
	leaveMessage: "Horizon Lounge",

	// ## Default network

	// ### `defaults`
	//
	// Specifies default network information that will be used as placeholder
	// values in the *Connect* window.
	//
	// The available keys for the `defaults` object are:
	//
	// - `name`: Name to display in the channel list of The Lounge. This value is
	//   not forwarded to the IRC network.
	// - `host`: IP address or hostname of the IRC server.
	// - `port`: Usually 6667 for unencrypted connections and 6697 for
	//   connections encrypted with TLS.
	// - `password`: Connection password. If the server supports SASL capability,
	//   then this password will be used in SASL authentication.
	// - `tls`: Enable TLS connections
	// - `rejectUnauthorized`: Whether the server certificate should be verified
	//   against the list of supplied Certificate Authorities (CAs) by your
	//   Node.js installation.
	// - `nick`: Nick name. Percent signs (`%`) will be replaced by random
	//   numbers from 0 to 9. For example, `Guest%%%` may become `Guest123`.
	// - `username`: User name.
	// - `realname`: Real name displayed by some clients. Defaults to the nick if set to ""
	// - `leaveMessage`: Network specific leave message (overrides global leaveMessage)
	// - `join`: Comma-separated list of channels to auto-join once connected.
	//
	// This value is set to connect to the official channel of The Lounge on
	// Libera.Chat by default:
	//
	// ```js
	// defaults: {
	//   name: "Libera.Chat",
	//   host: "irc.libera.chat",
	//   port: 6697,
	//   password: "",
	//   tls: true,
	//   rejectUnauthorized: true,
	//   nick: "thelounge%%",
	//   username: "thelounge",
	//   realname: "The Lounge User",
	//   join: "#thelounge"
	// }
	// ```
	defaults: {
		name: "Libera.Chat",
		host: "irc.libera.chat",
		port: 6697,
		password: "",
		tls: true,
		rejectUnauthorized: true,
		nick: "thelounge%%",
		username: "thelounge",
		realname: "",
		join: "#thelounge",
		leaveMessage: "",
	},

	// ### `lockNetwork`
	//
	// When set to `true`, users will not be able to modify host, port and TLS
	// settings and will be limited to the configured network.
	// These fields will also be hidden from the UI.
	//
	// This value is set to `false` by default.
	lockNetwork: false,

	// ## User management

	// ### `messageStorage`

	// The Lounge can log user messages, for example to access them later or to
	// reload messages on server restart.

	// Set this array with one or multiple values to enable logging:
	// - `text`: Messages per network and channel will be stored as text files.
	//   **Messages will not be reloaded on restart.**
	// - `sqlite`: Messages are stored in SQLite database files, one per user.
	//
	// Logging can be disabled globally by setting this value to an empty array
	// `[]`. Logging is also controlled per user individually in the `log` key of
	// their JSON configuration file.
	//
	// This value is set to `["sqlite", "text"]` by default.
	messageStorage: ["sqlite", "text"],

	// ### `storagePolicy`

	// When the sqlite storage is in use, control the maximum storage duration.
	// A background task will periodically clean up messages older than the limit.

	// The available keys for the `storagePolicy` object are:
	//
	// - `enabled`: If this is false, the cleaning task is not running.
	// - `maxAgeDays`: Maximum age of an entry in days.
	// - `deletionPolicy`: Controls what types of messages are being deleted.
	//   Valid options are:
	//   - `statusOnly`: Only delete message types which are status related (e.g. away, back, join, parts, mode, ctcp...)
	//     but keep actual messages from nicks. This keeps the DB size down while retaining "precious" messages.
	//   - `everything`: Delete everything, including messages from irc nicks
	storagePolicy: {
		enabled: false,
		maxAgeDays: 7,
		deletionPolicy: "statusOnly",
	},

	// ### `searchIndex`
	//
	// When `sqlite` message storage is enabled, The Lounge maintains an SQLite
	// FTS5 trigram search index (`messages_fts`, roughly 20% of the `messages`
	// table size) for fast substring search over message history.
	//
	// Set this to `false` to disable the trigram search index and save disk
	// space (any existing `messages_fts` index is dropped when the database is
	// opened; run `thelounge storage vacuum` to reclaim the freed space).
	// Searches will still work by falling back to linear `LIKE` scans, which
	// are slower on large histories. Turning this back to `true` later recreates
	// the index and backfills existing history in the background.
	//
	// This value is set to `true` by default.
	searchIndex: true,

	// ### `massEventDetection`
	//
	// Configure detection and aggregation of mass IRC events (netsplits/reconnects).
	// When enabled, rapid consecutive status messages are buffered and displayed as
	// a single summary message instead of flooding the chat with individual messages.
	// The individual messages are still written to message storage, so history
	// loaded from storage (for example after a restart) shows them instead of the
	// summary.
	//
	// The available keys for the `massEventDetection` object are:
	//
	// - `enable`: When set to `true`, mass event detection is active.
	// - `threshold`: Number of status messages within the window that triggers
	//   mass event mode.
	// - `windowMs`: Time window in milliseconds for counting messages toward threshold.
	// - `cooldownMs`: Time in milliseconds of inactivity before ending a mass event.
	// - `maxDurationMs`: Maximum duration of a mass event in milliseconds (safety limit).
	// - `refreshNamesAfter`: Whether to send NAMES after mass event ends to refresh
	//   the user list.
	//
	// By default, mass event detection is enabled and triggers on 10 messages
	// within 10 seconds, ends after 10 seconds without one or after 5 minutes, and
	// refreshes the user list afterwards:
	massEventDetection: {
		enable: true,
		threshold: 10,
		windowMs: 10000,
		cooldownMs: 10000,
		maxDurationMs: 300000,
		refreshNamesAfter: true,
	},

	// ### `useHexIp`
	//
	// When set to `true`, users' IP addresses will be encoded as hex.
	//
	// This is done to share the real user IP address with the server for host
	// masking purposes. This is encoded in the `username` field and only supports
	// IPv4.
	//
	// This value is set to `false` by default.
	useHexIp: false,

	// ## Trackers
	//
	// ### `trackers`
	//
	// Private trackers and the IRC network their users chat on, keyed by a short
	// id. An entry is used for two things:
	//
	// - With the enhanced context menu enabled, right-clicking a user on the
	//   tracker's network offers a "Tracker Profile" link to their profile on
	//   the tracker's website. For a message relayed from the website's
	//   shoutbox, the link goes to the profile of the person who wrote it.
	// - Shoutbox bridge matchers (`client/js/helpers/shoutbox-bridge/matchers.ts`)
	//   refer to a tracker by its id, and only rewrite bridged messages on that
	//   tracker's network and channels.
	//
	// Each entry has:
	//
	// - `name`: the tracker's name.
	// - `network`: the IRC server hostname, compared case-insensitively with the
	//   server address of the user's network, and with the name the server
	//   gives when it is connected to. A bouncer such as ZNC passes on that
	//   name from the IRC server behind it, so it is what matches there; the
	//   name has to be exactly this hostname.
	// - `channels` (optional): the tracker's channels, for when several trackers
	//   share one IRC network. Omit if the whole network belongs to the tracker.
	// - `profileUrl` (optional): address of a user's profile, or of the
	//   tracker's user search, with `{nick}` where the nick goes. On trackers
	//   whose IRC server shows users as `<user id>@<name>.<class>.<tracker>`,
	//   use `{ident}` for the user id instead: The Lounge asks the IRC server
	//   who the user is when the link is clicked, without showing that
	//   anywhere. Leave `profileUrl` out if profiles can be found neither way;
	//   no link is offered then.
	// - `userHost` (optional, for `{ident}` addresses): what the hostname of the
	//   tracker's users looks like, with `*` for any text. A link is only
	//   offered for users it matches, which also tells the tracker's users
	//   apart in private messages on a network it shares with others.
	// - `disabled` (optional): set to `true` to ignore the entry.
	//
	// What you set here is merged with the list below, entry by entry, so you
	// only write what you add or change. For example, to add a tracker, give
	// another one a different profile address and drop a third:
	//
	// ```js
	// trackers: {
	//   EX: {
	//     name: "Example",
	//     network: "irc.example.org",
	//     channels: ["#example"],
	//     profileUrl: "https://example.org/user/{nick}/profile",
	//   },
	//   SP: {profileUrl: "https://seedpool.org/users/{nick}"},
	//   LST: null,
	// },
	// ```
	//
	// Set `trackers` to `null` to turn all of this off.
	//
	// The older `torrentSites` and `defaultTorrentSiteInfo` options are still
	// read if your config has them. As before, a `torrentSites` list replaces
	// the list below instead of being merged with it.
	trackers: {
		ULCX: {
			name: "Upload.cx",
			network: "irc.upload.cx",
			channels: ["#Announce", "#ULCX", "#Support"],
			profileUrl: "https://upload.cx/users/{nick}",
		},
		ATH: {
			name: "Aither",
			network: "irc.aither.cc",
			profileUrl: "https://aither.cc/users/{nick}",
		},
		RFX: {
			name: "Reelflix",
			network: "irc.reelflix.cc",
			profileUrl: "https://reelflix.cc/users/{nick}",
		},
		SP: {
			name: "Seedpool",
			network: "irc.seedpool.org",
			profileUrl: "https://seedpool.org/users/{nick}",
		},
		HHD: {
			name: "HomieHelpdesk",
			network: "irc.homiehelpdesk.net",
			profileUrl: "https://homiehelpdesk.net/users/{nick}",
		},
		DP: {
			name: "DarkPeers",
			network: "irc.darkpeers.org",
			profileUrl: "https://darkpeers.org/users/{nick}",
		},
		BLU: {
			name: "Blutopia",
			network: "irc.p2p-network.net",
			channels: ["#blutopia"],
			profileUrl: "https://blutopia.cc/users/{nick}",
		},
		RAS: {
			name: "Rastastugan",
			network: "irc.rizon.net",
			channels: ["#rastastugan"],
			profileUrl: "https://rastastugan.org/users/{nick}",
		},
		BAKA: {
			name: "BakaBT",
			network: "irc.rizon.net",
			channels: ["#bakabt"],
			profileUrl: "https://bakabt.me/users.php?search={nick}",
		},
		LST: {
			name: "LST",
			network: "irc.lst.gg",
			profileUrl: "https://lst.gg/users/{nick}",
		},
		LUME: {
			name: "Luminarr",
			network: "irc.luminarr.me",
			profileUrl: "https://luminarr.me/users/{nick}",
		},
		STC: {
			name: "Skip The Commercials",
			network: "irc.skipthecommercials.xyz",
			profileUrl: "https://skipthecommercials.xyz/users/{nick}",
		},
		RHD: {
			name: "Rocket HD",
			network: "irc.rocket-hd.cc",
			profileUrl: "https://rocket-hd.cc/users/{nick}",
		},
		A4K: {
			name: "Aura4K",
			network: "irc.aura4k.net",
			profileUrl: "https://aura4k.net/users/{nick}",
		},
		MNS: {
			name: "MidnightScene",
			network: "irc.midnightscene.cc",
			profileUrl: "https://midnightscene.cc/users/{nick}",
		},
		"OE+": {
			name: "OnlyEncodes+",
			network: "irc.onlyencodes.cc",
			profileUrl: "https://onlyencodes.cc/users/{nick}",
		},
		IHD: {
			name: "InfinityHD",
			network: "irc.infinityhd.net",
			profileUrl: "https://infinityhd.net/users/{nick}",
		},
		YUS: {
			name: "Yu-Scene",
			network: "irc.yu-scene.net",
			profileUrl: "https://yu-scene.net/users/{nick}",
		},
		ZNTH: {
			name: "Zenith",
			network: "irc.znth.cx",
			profileUrl: "https://znth.cx/users/{nick}",
		},
		AC: {
			name: "AnimeCove",
			network: "irc.animecove.moe",
			profileUrl: "https://animecove.moe/users/{nick}",
		},
		ANT: {
			name: "Anthelion",
			network: "irc.anthelion.me",
			channels: [
				"#ant",
				"#ant-announce",
				"#ant-help",
				"#ant-disabled",
				"#ant-invites",
				"#ant-shout",
			],
			// Profiles on this tracker can't be found by nick
		},
		RED: {
			name: "Redacted",
			network: "irc.scratch-network.net",
			channels: [
				"#redacted",
				"#red-PU",
				"#red-lounge",
				"#unfiltered",
				"#red-TM",
				"#red-dev",
				"#red-etm",
				"#red-ptm",
				"#red-metadata",
			],
			profileUrl: "https://redacted.sh/user.php?id={ident}",
			userHost: "*.redacted.sh",
		},
		OPS: {
			name: "Orpheus",
			network: "irc.orpheus.network",
			profileUrl: "https://orpheus.network/user.php?id={ident}",
			userHost: "*.orpheus.network",
		},
		GGN: {
			name: "GazelleGames",
			network: "irc.gazellegames.net",
			profileUrl: "https://gazellegames.net/user.php?id={ident}",
			userHost: "*.gazellegames.net",
		},
		AB: {
			name: "AnimeBytes",
			network: "irc.animefriends.moe",
			profileUrl: "https://animebytes.tv/user.php?id={ident}",
			userHost: "*.AnimeBytes",
		},
		MAM: {
			name: "MyAnonamouse",
			network: "irc.myanonamouse.net",
			profileUrl: "https://www.myanonamouse.net/u/{nick}",
		},
		HDB: {
			name: "HDBits",
			network: "irc.p2p-network.net",
			channels: ["#hdbits"],
			profileUrl: "https://hdbits.org/users.php?search={nick}",
		},
		TL: {
			name: "TorrentLeech",
			network: "irc.torrentleech.org",
			profileUrl: "https://www.torrentleech.org/profile/{nick}/",
		},
		PTP: {
			name: "PassThePopcorn",
			network: "irc.passthepopcorn.me",
			profileUrl: "https://passthepopcorn.me/user.php?action=search&username={nick}",
		},
		PXC: {
			name: "PixelCove",
			network: "irc.digitalirc.org",
			channels: ["#pixelcove"],
			// Profiles need a search with the user's tracker login: see the
			// thelounge-tracker-user-lookup package
		},
		DC: {
			name: "DigitalCore",
			network: "irc.digitalcore.club",
			// Profiles need a search with the user's tracker login: see the
			// thelounge-tracker-user-lookup package
		},
	},

	// ### `packageConfig`
	//
	// Settings of installed packages, by package name. Each package documents
	// its own; for example:
	//
	// ```js
	// packageConfig: {
	// 	"thelounge-tracker-avatars": {ratePerMinute: 5},
	// },
	// ```
	//
	// Packages that run server code with the advanced package API only do so
	// once allowed: `thelounge packages allow <name>` (you are asked when
	// installing them).
	packageConfig: {},

	// ### `gifs`
	//
	// GIF search for the message box's GIF picker. The server does the
	// searching, so browsers never contact the provider; a picked GIF is sent
	// as a link. The keys below are this project's own; put your own Giphy or
	// Tenor key here to use yours instead.
	//
	// - `enable`: set to `false` to hide the GIF picker.
	// - `provider`: the default, `"giphy"`, `"tenor"` or `"klipy"`. Users can
	//   switch to any other provider that has a key (Settings → Input and
	//   typing).
	// - `giphyKey`: a Giphy API key (developers.giphy.com).
	// - `tenorKey`: a Tenor API key. Keys from Google Cloud (starting with
	//   `AIza`) use Tenor's v2 API, older Tenor keys its v1 API.
	// - `klipyKey`: a KLIPY API key. The built-in one is a test key, shared by
	//   every Lounge that uses it and limited to about 100 searches a minute;
	//   get your own at partner.klipy.com for higher limits.
	// - `rating`: the most mature content allowed: `"g"`, `"pg"`, `"pg-13"`
	//   or `"r"`.
	gifs: {
		enable: true,
		provider: "giphy",
		giphyKey: "Gc7131jiJuvI7IdN0HZ1D7nh0ow5BU6g",
		tenorKey: "3Z0688EVWYKH",
		klipyKey: "bA9nOCYnCLJhSswsDyJQcGMiigKFLuh2WaZRjzZF8ZfTDxLIrph5CGcHspLqZo9n",
		rating: "pg-13",
	},

	// ## WEBIRC support
	//
	// When enabled, The Lounge will pass the connecting user's host and IP to the
	// IRC server. Note that this requires to obtain a password from the IRC
	// network that The Lounge will be connecting to and generally involves a lot
	// of trust from the network you are connecting to.
	//
	// There are 2 ways to configure the `webirc` setting:
	//
	// - **Basic**: an object where keys are IRC hosts and values are passwords.
	//   For example:
	//
	//   ```json
	//   webirc: {
	//     "irc.example.net": "thisiswebircpassword1",
	//     "irc.example.org": "thisiswebircpassword2",
	//   },
	//   ```
	//
	// - **Advanced**: an object where keys are IRC hosts and values are functions
	//   that take two arguments (`webircObj`, `network`) and return an
	//   object to be directly passed to `irc-framework`. `webircObj` contains the
	//   generated object which you can modify. For example:
	//
	//   ```js
	//   webirc: {
	//     "irc.example.com": (webircObj, network) => {
	//       webircObj.password = "thisiswebircpassword";
	//       webircObj.hostname = `webirc/${webircObj.hostname}`;
	//       return webircObj;
	//     },
	//   },
	//   ```
	//
	// WEBIRC is not used for a network the user connects to through a SOCKS
	// proxy, as the password would be sent to that proxy.
	//
	// This value is set to `null` to disable WEBIRC by default.
	webirc: null,

	// ## identd and oidentd support

	// ### `identd`
	//
	// Run The Lounge with `identd` support.
	//
	// The available keys for the `identd` object are:
	//
	// - `enable`: When `true`, the identd daemon runs on server start.
	// - `port`: Port to listen for ident requests.
	//
	// The value of `enable` is set to `false` to disable `identd` support by
	// default, in which case the value of `port` is ignored. The default value of
	// `port` is 113.
	identd: {
		enable: false,
		port: 113,
	},

	// ### `oidentd`
	//
	// When this setting is a string, this enables `oidentd` support using the
	// configuration file located at the given path.
	//
	// This is set to `null` by default to disable `oidentd` support.
	oidentd: null,

	// ## LDAP support

	// These settings enable and configure LDAP authentication.
	//
	// They are only being used in private mode. To know more about private mode,
	// see the `public` setting above.

	//
	// The authentication process works as follows:
	//
	// 1. The Lounge connects to the LDAP server with its system credentials.
	// 2. It performs an LDAP search query to find the full DN associated to the
	//    user requesting to log in.
	// 3. The Lounge tries to connect a second time, but this time using the
	//    user's DN and password. Authentication is validated if and only if this
	//    connection is successful.
	//
	// The search query takes a couple of parameters in `searchDN`:
	//
	// - a base DN `searchDN/base`. Only children nodes of this DN will likely
	//   be returned;
	// - a search scope `searchDN/scope` (see LDAP documentation);
	// - the query itself, built as `(&(<primaryKey>=<username>) <filter>)`
	//   where `<username>` is the user name provided in the log in request,
	//   `<primaryKey>` is provided by the config and `<filter>` is a filtering
	//   complement also given in the config, to filter for instance only for
	//   nodes of type `inetOrgPerson`, or whatever LDAP search allows.
	//
	// Alternatively, you can specify the `bindDN` parameter. This will make The
	// Lounge ignore `searchDN` options and assume that the user DN is always
	// `<bindDN>,<primaryKey>=<username>`, where `<username>` is the user name
	// provided in the log in request, and `<bindDN>` and `<primaryKey>` are
	// provided by the configuration.
	//
	// The available keys for the `ldap` object are:
	ldap: {
		// - `enable`: when set to `false`, LDAP support is disabled and all other
		//   values are ignored.
		enable: false,

		// - `url`: A url of the form `ldaps://<ip>:<port>`.
		//   For plain connections, use the `ldap` scheme.
		url: "ldaps://example.com",

		// - `tlsOptions`: LDAP connection TLS options (only used if scheme is
		//   `ldaps://`). It is an object whose values are Node.js' `tls.connect()`
		//   options. It is set to `{}` by default.
		//   For example, this option can be used in order to force the use of IPv6:
		//   ```js
		//   {
		//     host: 'my::ip::v6',
		//     servername: 'example.com'
		//   }
		//   ```
		tlsOptions: {},

		// - `primaryKey`: LDAP primary key. It is set to `"uid"` by default.
		primaryKey: "uid",

		// - `baseDN`: LDAP base DN, alternative to `searchDN`. For example, set it
		//   to `"ou=accounts,dc=example,dc=com"`.
		//   When unset, the LDAP auth logic with use `searchDN` instead to locate users.

		// - `searchDN`: LDAP search DN settings. This defines the procedure by
		//   which The Lounge first looks for the user DN before authenticating them.
		//   It is ignored if `baseDN` is specified. It is an object with the
		//   following keys:
		searchDN: {
			//   - `rootDN`: This bind DN is used to query the server for the DN of
			//     the user. This is supposed to be a system user that has access in
			//     read-only to the DNs of the people that are allowed to log in.
			//     It is set to `"cn=thelounge,ou=system-users,dc=example,dc=com"` by
			//     default.
			rootDN: "cn=thelounge,ou=system-users,dc=example,dc=com",

			//   - `rootPassword`: Password of The Lounge LDAP system user.
			rootPassword: "1234",

			//   - `filter`: it is set to `"(&(objectClass=person)(memberOf=ou=accounts,dc=example,dc=com))"`
			//     by default.
			filter: "(&(objectClass=person)(memberOf=ou=accounts,dc=example,dc=com))",

			//   - `base`: LDAP search base (search only within this node). It is set
			//     to `"dc=example,dc=com"` by default.
			base: "dc=example,dc=com",

			//   - `scope`: LDAP search scope. It is set to `"sub"` by default.
			scope: "sub",
		},
	},

	// ## Debugging settings

	// The `debug` object contains several settings to enable debugging in The
	// Lounge. Use them to learn more about an issue you are noticing but be aware
	// this may produce more logging or may affect connection performance so it is
	// not recommended to use them by default.
	//
	// All values in the `debug` object are set to `false`.
	debug: {
		// ### `debug.logs`
		//
		// When set to true, this enables extra debugging output
		logs: false,
		// ### `debug.ircFramework`
		//
		// When set to true, this enables extra debugging output provided by
		// [`irc-framework`](https://github.com/kiwiirc/irc-framework), the
		// underlying IRC library for Node.js used by The Lounge.
		ircFramework: false,

		// ### `debug.raw`
		//
		// When set to `true`, this enables logging of raw IRC messages into each
		// server window, displayed on the client.
		raw: false,
	},
};
