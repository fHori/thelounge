import _ from "lodash";
import {WebSocketServer as wsServer} from "ws";
import express, {NextFunction, Request, Response} from "express";
import {rateLimit, ipKeyGenerator} from "express-rate-limit";
import fs from "fs";
import {Server as ioServer, Socket as ioSocket} from "socket.io";
import dns from "dns";
import colors from "./colors.js";
import net from "net";

import log from "./log.js";
import Client from "./client.js";
import ClientManager from "./clientManager.js";
import {stopStorageThread} from "./plugins/messageStorage/sqliteThread.js";
import Uploader from "./plugins/uploader.js";
import Helper from "./helper.js";
import Config, {type ReloadResult} from "./config.js";
import {watchConfig} from "./configWatcher.js";
import Identification from "./identification.js";
import changelog from "./plugins/changelog.js";
import inputs from "./plugins/inputs/index.js";
import Auth from "./plugins/auth.js";
import {VALID_TYPING_STATUSES} from "../shared/types/typing.js";
import {injectServerConfig} from "./plugins/html-config.js";

import themes from "./plugins/packages/themes.js";
themes.loadLocalThemes();

import packages from "./plugins/packages/index.js";
import {callMethod, routeFor, setTransport, socketEvent} from "./plugins/packages/advanced.js";
import {
	dropAssetTickets,
	issueAssetTicket,
	servePrivateAsset,
} from "./plugins/packages/privateAssets.js";
import {NetworkWithIrcFramework} from "./models/network.js";
import Utils from "./command-line/utils.js";
import type {
	ClientToServerEvents,
	ServerToClientEvents,
	InterServerEvents,
	SocketData,
	AuthPerformData,
} from "../shared/types/socket-events";
import {ChanType} from "../shared/types/chan.js";
import type {SearchResultsChunk} from "../shared/types/storage.js";
import {isSearchCursor} from "./searchCursor.js";
import {LoginThrottle, ipKey, userKey} from "./login-throttle.js";
import * as passkeys from "./passkeys.js";
import {UAParser} from "ua-parser-js";
import type {SignInOptions} from "../shared/types/passkey.js";
import * as oidc from "./oidc.js";
import {requestOrigin} from "./requestOrigin.js";
import {precompressed, setStaticHeaders} from "./staticAssets.js";
import {setBrowserVisible} from "./plugins/readMarker.js";
import {
	lookupUser,
	METADATA_AVATARS_SETTING,
	METADATA_EXPERIMENT,
	metadataEnabled,
	metadataState,
	trackAvatars,
} from "./plugins/metadata.js";
import * as youtube from "./plugins/irc-events/youtube.js";
import {
	allowGifSearch,
	fetchGifFile,
	gifImageHosts,
	gifProviders,
	searchGifs,
	type Gif,
} from "./plugins/gifs.js";
import {
	LockedSharedConfiguration,
	SharedConfiguration,
	ConfigNetDefaults,
	LockedConfigNetDefaults,
} from "../shared/types/config.js";
import {userTrackerLimits, userTrackersSetting} from "../shared/trackers.js";
import {sanitizeThemeOptionsSetting} from "../shared/themeOptions.js";
import {offerLink, previewFor} from "./plugins/irc-events/link.js";
import {setPackageStorage} from "../shared/packageStorage.js";
import {faviconFor} from "./plugins/favicon.js";
import {findLinksWithSchema} from "../shared/linkify.js";
import {cleanIrcMessage} from "../shared/irc.js";
import type {ConversationLink, UserProfile} from "../shared/types/profile.js";
import {MessageType, type LinkPreview, type SharedMsg} from "../shared/types/msg.js";
import {
	clampPreviewsPerMessage,
	previewsPerMessage,
	serverOwnedSettings,
} from "../shared/settings.js";
import {
	parseBlockEntries,
	previewBlockMaxLength,
	previewBlockSettings,
} from "../shared/previewBlocklist.js";
import {isValidNetworkStyles, isValidUserStyles} from "../shared/customStyles.js";
import {isValidChannelCategories} from "../shared/channelCategories.js";
import {isValidUserActions} from "../shared/userActions.js";

type ServerOptions = {
	dev: boolean;
};

// Cached built HTML (production only — read once at startup)
let cachedHtml: string | null = null;

type Socket = ioSocket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
export type Server = ioServer<
	ClientToServerEvents,
	ServerToClientEvents,
	InterServerEvents,
	SocketData
>;

export type ServerInstance = {
	httpServer: import("http").Server | import("https").Server;
	io: Server;
	stop: (callback: (err?: Error) => void) => void;
};

// A random number that will force clients to reload the page if it differs
const serverHash = Math.floor(Date.now() * Math.random());

let manager: ClientManager | null = null;
let isDev = false;
let loginThrottle: LoginThrottle | null = null;
const passkeyChallenges = new passkeys.ChallengeStore();
const oidcState = new oidc.OidcState();
const OIDC_COOKIE = "thelounge_oidc";
// Ties the one-time sign-in code to the browser the callback sent it to
const OIDC_CODE_COOKIE = "thelounge_oidc_code";

function oidcEnabled() {
	return !Config.values.public && Config.values.oidc.enable;
}

function getLoginThrottle() {
	loginThrottle ??= new LoginThrottle(Config.values.loginThrottle);
	return loginThrottle;
}

function passkeysEnabled() {
	return !Config.values.public && Config.values.passkeys.enable;
}

function passwordSignInEnabled() {
	return Config.values.passwordSignIn !== false;
}

// Password sign-in must be followed by a passkey
function passkeyRequired() {
	return passkeysEnabled() && Config.values.passkeys.require && passwordSignInEnabled();
}

// Whether the user can still get in after removing their last passkey
export function hasOtherSignIn(client: Client) {
	return (
		(passwordSignInEnabled() && (Config.values.ldap.enable || !!client.config.password)) ||
		(oidcEnabled() && !!client.config.oidcSubject)
	);
}

// Turns off sign-in methods whose settings don't work, and keeps password
// sign-in on when nothing else is left. Runs at startup and after each config
// reload, which takes these settings from config.js again.
export function checkSignInConfig() {
	if (passkeysEnabled()) {
		for (const problem of passkeys.validatePasskeyConfig(Config.values.passkeys)) {
			log.warn(`${problem}. Passkeys are turned off.`);
			Config.values.passkeys.enable = false;
		}
	}

	if (oidcEnabled()) {
		for (const problem of oidc.validateOidcConfig(Config.values.oidc)) {
			log.warn(`${problem}. OIDC sign-in is turned off.`);
			Config.values.oidc.enable = false;
		}
	}

	if (!Config.values.public && !passwordSignInEnabled() && !passkeysEnabled() && !oidcEnabled()) {
		log.warn(
			"passwordSignIn is false, but there is no other way to sign in. Password sign-in stays on."
		);
		Config.values.passwordSignIn = true;
	}
}

function signInOptions(): SignInOptions {
	return {
		passkeys: passkeysEnabled(),
		password: passwordSignInEnabled(),
		oidc: oidcEnabled() ? {name: Config.values.oidc.name || "SSO"} : undefined,
	};
}

// Sockets that passed the password and now owe a passkey
const secondFactorPending = new Map<string, {client: Client; done: () => void}>();

function getRelyingParty(socket: Socket) {
	return passkeys.resolveRelyingParty(
		Config.values.passkeys,
		socket.handshake.headers,
		getClientSecure(socket),
		Config.values.reverseProxy
	);
}

export default async function (
	options: ServerOptions = {
		dev: false,
	}
): Promise<ServerInstance> {
	log.info(`The Lounge ${colors.green(Helper.getVersion())} \
(Node.js ${colors.green(process.versions.node)} on ${colors.green(process.platform)} ${
		process.arch
	})`);
	log.info(`Configuration file: ${colors.green(Config.getConfigPath())}`);

	const staticOptions = {
		redirect: false,
		maxAge: 86400 * 1000,
	};
	const publicRoot = Utils.getFileFromRelativeToRoot("public");

	const app = express();

	isDev = options.dev;

	if (options.dev) {
		await (await import("./plugins/dev-server.js")).default(app);
	}

	app.set("env", "production")
		.disable("x-powered-by")
		.use(allRequests)
		.use(addSecurityHeaders)
		.get("/", indexRequest)
		.get("/service-worker.js", forceNoCacheRequest)
		// This prefix bypasses both the production service worker's cache and static storage.
		.get(/^\/storage\/package-private\/([^/]+)\/(.+)$/, (req, res) => {
			const params = req.params as unknown as Record<string, string>;
			return servePrivateAsset(req, res, params[0], params[1]);
		})
		// The dev server serves its own in-memory build, never what is on disk
		.use(options.dev ? noop : precompressed(publicRoot))
		.use(
			express.static(publicRoot, {
				...staticOptions,
				...(options.dev ? {} : {setHeaders: setStaticHeaders}),
			})
		)
		.use(
			"/storage/",
			express.static(Config.getStoragePath(), {
				...staticOptions,
				setHeaders: setStorageHeaders,
			})
		);

	if (Config.values.fileUpload.enable) {
		Uploader.router(app);
	}

	// This route serves *installed themes only*. Local themes are served directly
	// from the `public/themes/` folder as static assets, without entering this
	// handler. Remember this if you make changes to this function, serving of
	// local themes will not get those changes.
	app.get("/themes/:theme.css", (req, res) => {
		const themeName = encodeURIComponent(req.params.theme);
		const theme = themes.getByName(themeName);

		if (theme === undefined || theme.filename === undefined) {
			return res.status(404).send("Not found");
		}

		return res.sendFile(theme.filename);
	});

	// Routes of packages with the advanced API (see plugins/packages/advanced.ts)
	app.get(/^\/packages\/([^/]+)\/x\/(.+)$/, (req, res) => {
		const params = req.params as unknown as Record<string, string>;
		const route = routeFor(params[0], params[1]);

		if (!route) {
			return res.status(404).send("Not found");
		}

		res.setHeader("X-Content-Type-Options", "nosniff");
		return route.handler(req, res, route.rest);
	});

	// Generous: a page load asks for each package file once
	const packageFileLimit = rateLimit({
		windowMs: 60 * 1000,
		limit: 600,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		keyGenerator: (req) => ipKeyGenerator(requestClientIp(req)),
		validate: {xForwardedForHeader: false},
	});

	app.get("/packages/:package/*file", packageFileLimit, (req, res) => {
		const packageName = String(req.params.package);
		const wanted = `${packageName}/${([] as string[]).concat(req.params.file).join("/")}`;
		// The path comes from the loaded packages' own file list, not the URL
		const entry = packages.getFiles().find((file) => file === wanted);

		if (!entry || !packages.getPackage(packageName)) {
			return res.status(404).send("Not found");
		}

		// root keeps the file inside the package folder
		return res.sendFile(entry.slice(packageName.length + 1), {
			root: Config.getPackageModulePath(packageName),
		});
	});

	checkSignInConfig();

	// Each start holds a pending sign-in, and the number held is capped, so a
	// flood of starts would push out other people's sign-ins in progress
	const oidcLimit = rateLimit({
		windowMs: 60 * 1000,
		limit: 30,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		keyGenerator: (req) => ipKeyGenerator(requestClientIp(req)),
		validate: {xForwardedForHeader: false},
	});

	app.get("/auth/oidc/start", oidcLimit, oidcStart);
	app.get("/auth/oidc/callback", oidcLimit, oidcCallback);

	if (Config.values.public && (Config.values.ldap || {}).enable) {
		log.warn(
			"Server is public and set to use LDAP. Set to private mode if trying to use LDAP authentication."
		);
	}

	let server: import("http").Server | import("https").Server;

	if (!Config.values.https.enable) {
		const createServer = (await import("http")).createServer;
		server = createServer(app);
	} else {
		const keyPath = Helper.expandHome(Config.values.https.key);
		const certPath = Helper.expandHome(Config.values.https.certificate);
		const caPath = Helper.expandHome(Config.values.https.ca);

		if (!keyPath.length || !fs.existsSync(keyPath)) {
			log.error("Path to SSL key is invalid. Stopping server...");
			process.exit(1);
		}

		if (!certPath.length || !fs.existsSync(certPath)) {
			log.error("Path to SSL certificate is invalid. Stopping server...");
			process.exit(1);
		}

		if (caPath.length && !fs.existsSync(caPath)) {
			log.error("Path to SSL ca bundle is invalid. Stopping server...");
			process.exit(1);
		}

		const createServer = (await import("https")).createServer;
		server = createServer(
			{
				key: fs.readFileSync(keyPath),
				cert: fs.readFileSync(certPath),
				ca: caPath ? fs.readFileSync(caPath) : undefined,
			},
			app
		);
	}

	let listenParams:
		| string
		| {
				port: number;
				host: string | undefined;
		  };

	if (typeof Config.values.host === "string" && Config.values.host.startsWith("unix:")) {
		listenParams = Config.values.host.replace(/^unix:/, "");
	} else {
		listenParams = {
			port: Config.values.port,
			host: Config.values.host,
		};
	}

	server.on("error", (err) => log.error(`${err}`));

	let sockets: Server | null = null;
	let identd: Identification | null = null;

	return new Promise<ServerInstance>((resolve, reject) => {
		server.listen(listenParams, () => {
			// Fail start-up instead of hanging when anything below throws
			(async () => {
				if (typeof listenParams === "string") {
					log.info("Available on socket " + colors.green(listenParams));
				} else {
					const protocol = Config.values.https.enable ? "https" : "http";
					const address = server?.address();

					if (address && typeof address !== "string") {
						// Node.js changed address.family from number (4, 6) to string ("IPv4", "IPv6")
						// in v18, but may revert this change. Support both formats for compatibility.
						const family = address.family as string | number;

						if (family === "IPv6" || family === 6) {
							address.address = "[" + address.address + "]";
						}

						log.info(
							"Available at " +
								colors.green(`${protocol}://${address.address}:${address.port}/`) +
								` in ${colors.bold(Config.values.public ? "public" : "private")} mode`
						);
					}
				}

				// This should never happen
				if (!server) {
					return;
				}

				sockets = new ioServer(server, {
					wsEngine: wsServer,
					cookie: false,
					serveClient: false,
					transports: Config.values.transports,
					pingTimeout: 60000,
					// History batches are large, repetitive JSON (about 5x
					// smaller deflated). Small frequent frames are left alone.
					perMessageDeflate: {
						threshold: 1024,
					},
				});

				// The sign-in code's cookie is read from this handshake, then
				// it has done its job
				sockets.engine.on(
					"initial_headers",
					(headers: Record<string, string>, req: {headers: {cookie?: string}}) => {
						if (readCookie(req, OIDC_CODE_COOKIE) !== undefined) {
							headers["Set-Cookie"] =
								`${OIDC_CODE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
						}
					}
				);

				sockets.on("connect", (socket) => {
					catchHandlerErrors(socket);
					socket.on("error", (err) => log.error(`io socket error: ${err}`));

					if (Config.values.public) {
						performAuthentication.call(socket, {});
					} else {
						socket.on("auth:perform", performAuthentication);
						socket.on("auth:passkey:options", passkeySignInOptions);
						socket.on("auth:passkey:second", passkeySecondFactor);
						socket.on("disconnect", () => {
							passkeyChallenges.delete(socket.id);
							passkeyChallenges.delete("second:" + socket.id);
							secondFactorPending.delete(socket.id);
						});
						socket.emit("auth:start", serverHash, signInOptions());
					}
				});

				manager = new ClientManager();
				trackAvatars(() => manager?.clients || []);

				// How packages with the advanced API reach users and their browsers
				setTransport({
					clients: () => manager?.clients || [],
					toClient: (client, pkg, event, data) =>
						client.emit("package:push", {pkg, event, data}),
					toSocket: (socketId, pkg, event, data) =>
						sockets?.to(socketId).emit("package:push", {pkg, event, data}),
				});

				await packages.loadPackages();

				const defaultTheme = themes.getByName(Config.values.theme);

				if (defaultTheme === undefined) {
					log.warn(
						`The specified default theme "${colors.red(
							Config.values.theme
						)}" does not exist, verify your config.`
					);
					Config.values.theme = "default";
				} else if (defaultTheme.themeColor) {
					Config.values.themeColor = defaultTheme.themeColor;
				}

				new Identification((identHandler, err) => {
					if (err) {
						log.error(`Could not start identd server, ${err.message}`);
						process.exit(1);
					} else if (!manager) {
						log.error("Could not start identd server, ClientManager is undefined");
						process.exit(1);
					}

					identd = identHandler;
					void manager.init(identHandler, sockets!);
				});

				Config.setThemeCheck((name) => themes.getByName(name) !== undefined);
				const stopConfigWatch = watchConfig(applyConfigReload);

				const stopUploadExpiry = Config.values.fileUpload.enable
					? Uploader.startExpiryCleanup()
					: undefined;

				if (stopUploadExpiry) {
					server.once("close", stopUploadExpiry);
				}

				// Handle ctrl+c and kill gracefully
				let suicideTimeout: NodeJS.Timeout | null = null;

				const exitGracefully = function () {
					if (suicideTimeout !== null) {
						return;
					}

					log.info("Exiting...");
					stopUploadExpiry?.();

					// Bound the drain even if an HTTP connection or storage worker stalls.
					suicideTimeout = setTimeout(() => {
						log.error("Timed out while shutting down");
						process.exit(1);
					}, 3000);

					packages.stopWatching();
					manager?.stopAutoloadUsers();
					stopConfigWatch();

					const clientsClosing = (manager?.clients ?? []).map(async (client) => {
						try {
							client.save.flush();
						} finally {
							await client.quit();
						}
					});

					if (Config.values.prefetchStorage) {
						log.info("Clearing prefetch storage folder, this might take a while...");

						import("./plugins/storage.js")
							.then(({default: storage}) => {
								storage.emptyDir();
							})
							.catch((err: Error) => {
								log.error(`Could not clear storage folder, ${err.message}`);
							});
					}

					// server.close() alone waits for every open connection, so a
					// tab still on the sign-in page would hold it until the timeout.
					// Socket.IO closes its connections first, then the HTTP server.
					const httpClosing = new Promise<void>((resolveClose, rejectClose) => {
						const closed = (err?: Error) => (err ? rejectClose(err) : resolveClose());

						if (sockets) {
							void sockets.close(closed);
						} else {
							server.close(closed);
						}
					});

					void Promise.allSettled([...clientsClosing, httpClosing]).then(
						async (results) => {
							const storage = await Promise.allSettled([stopStorageThread()]);
							const failures = [...results, ...storage].filter(
								(result) => result.status === "rejected"
							);

							for (const {reason} of failures) {
								log.error(`Could not finish shutdown: ${String(reason)}`);
							}

							if (suicideTimeout !== null) {
								clearTimeout(suicideTimeout);
							}

							process.exit(failures.length ? 1 : 0);
						}
					);
				};

				process.on("SIGINT", exitGracefully);
				process.on("SIGTERM", exitGracefully);

				// Clear storage folder after server starts successfully
				if (Config.values.prefetchStorage) {
					import("./plugins/storage.js")
						.then(({default: storage}) => {
							storage.emptyDir();
						})
						.catch((err: Error) => {
							log.error(`Could not clear storage folder, ${err.message}`);
						});
				}

				changelog.checkForUpdates(manager);

				// Create stop method that properly closes everything
				const stop = (callback: (err?: Error) => void) => {
					// Stop changelog update checks to clear the 24-hour timeout
					changelog.stopUpdateChecks();

					// Stop file watchers
					packages.stopWatching();
					stopConfigWatch();

					if (manager) {
						manager.stopAutoloadUsers();
					}

					// Remove signal handlers to prevent double-close on SIGTERM/SIGINT
					process.removeListener("SIGINT", exitGracefully);
					process.removeListener("SIGTERM", exitGracefully);

					// Close identd first, then HTTP server (which will auto-close Socket.IO)
					if (identd) {
						identd.close(() => {
							server.close(callback);
						});
					} else {
						server.close(callback);
					}
				};

				resolve({
					httpServer: server,
					io: sockets,
					stop,
				});
			})().catch(reject);
		});
	});
}

function getClientLanguage(socket: Socket): string | undefined {
	const acceptLanguage = socket.handshake.headers["accept-language"];

	if (typeof acceptLanguage === "string" && /^[\x00-\x7F]{1,50}$/.test(acceptLanguage)) {
		// only allow ASCII strings between 1-50 characters in length
		return acceptLanguage;
	}

	return undefined;
}

// The same address the rest of the server uses, behind a proxy too
function requestClientIp(req: Request): string {
	return Helper.clientIp(
		req.socket.remoteAddress,
		req.headers["x-forwarded-for"],
		Config.values.reverseProxy
	);
}

function getClientIp(socket: Socket): string {
	return Helper.clientIp(
		socket.handshake.address,
		socket.handshake.headers["x-forwarded-for"],
		Config.values.reverseProxy
	);
}

function getClientSecure(socket: Socket) {
	let secure = socket.handshake.secure;

	if (Config.values.reverseProxy && socket.handshake.headers["x-forwarded-proto"] === "https") {
		secure = true;
	}

	return secure;
}

function allRequests(_req: Request, res: Response, next: NextFunction) {
	res.setHeader("X-Content-Type-Options", "nosniff");
	return next();
}

function addSecurityHeaders(req: Request, res: Response, next: NextFunction) {
	const policies = [
		"default-src 'none'", // default to nothing
		"base-uri 'none'", // disallow <base>, has no fallback to default-src
		"form-action 'self'", // 'self' to fix saving passwords in Firefox, even though login is handled in javascript
		// The service worker fetches the remote CSS of custom stylesheets
		req.path === "/service-worker.js"
			? "connect-src 'self' https:"
			: "connect-src 'self' ws: wss:", // allow self for polling; websockets
		"style-src 'self' https: 'unsafe-inline'", // allow inline due to use in irc hex colors
		isDev ? "script-src 'self' 'unsafe-eval'" : "script-src 'self'", // javascript
		"worker-src 'self'", // service worker
		"manifest-src 'self'", // manifest.json
		"font-src 'self' https:", // allow loading fonts from secure sites (e.g. google fonts)
		"media-src 'self' https:", // self for notification sound; allow https media (audio previews)
	];

	// If prefetch is enabled, but storage is not, we have to allow mixed content
	// - https://user-images.githubusercontent.com is where we currently push our changelog screenshots
	// - data: is required for the HTML5 video player
	if (Config.values.prefetchStorage || !Config.values.prefetch) {
		// The GIF picker shows the providers' images directly
		const gifHosts = gifImageHosts()
			.map((host) => ` ${host}`)
			.join("");
		policies.push(`img-src 'self' data: https://user-images.githubusercontent.com${gifHosts}`);
		policies.unshift("block-all-mixed-content");
	} else {
		policies.push("img-src http: https: data:");
	}

	// The inline YouTube player, loaded only when the user presses play
	if (youtube.embedAllowed()) {
		policies.push(`frame-src ${youtube.embedOrigin}`);
	}

	res.setHeader("Content-Security-Policy", policies.join("; "));
	res.setHeader("Referrer-Policy", "no-referrer");

	return next();
}

function forceNoCacheRequest(_req: Request, res: Response, next: NextFunction) {
	// Intermittent proxies must not cache the following requests,
	// browsers must fetch the latest version of these files (service worker, source maps)
	res.setHeader("Cache-Control", "no-cache, no-transform");
	return next();
}

// Images from other sites, kept for link previews. They show inside a page as
// usual, but an SVG opened by itself is a document of its own on this address
function setStorageHeaders(res: Response, filePath: string) {
	res.setHeader(
		"Content-Security-Policy",
		"default-src 'none'; style-src 'unsafe-inline'; sandbox"
	);

	if (filePath.toLowerCase().endsWith(".svg")) {
		res.setHeader("Content-Disposition", "attachment");
	}
}

function noop(_req: Request, _res: Response, next: NextFunction) {
	return next();
}

function getBaseHtml(): string {
	if (cachedHtml) {
		return cachedHtml;
	}

	cachedHtml = fs.readFileSync(Utils.getFileFromRelativeToRoot("public", "index.html"), "utf-8");

	return cachedHtml;
}

function indexRequest(_req: Request, res: Response) {
	try {
		const html = injectServerConfig(getBaseHtml());
		res.setHeader("Content-Type", "text/html");
		// Names the current hashed assets, so it is always revalidated
		res.setHeader("Cache-Control", "no-cache");
		res.send(html);
	} catch (e) {
		const err = e as Error;
		log.error(`failed to serve index request: ${err.name}, ${err.message}`);
		res.sendStatus(500);
	}
}

/** Whether one more request is within `max` in the last minute. */
function perMinute(max: number) {
	const times: number[] = [];

	return () => {
		const now = Date.now();

		while (times.length && now - times[0] > 60000) {
			times.shift();
		}

		if (times.length >= max) {
			return false;
		}

		times.push(now);
		return true;
	};
}

function initializeClient(
	socket: Socket,
	client: Client,
	token: string,
	lastMessage: number,
	openChannel: number,
	browserVisible?: boolean
) {
	// Gone while its password or passkey was being checked: "disconnect" has
	// already fired, so nothing would ever detach it again
	if (!socket.connected) {
		return;
	}

	socket.off("auth:perform", performAuthentication);
	socket.off("auth:passkey:options", passkeySignInOptions);
	socket.off("auth:passkey:second", passkeySecondFactor);
	passkeyChallenges.delete(socket.id);
	socket.emit("auth:success");

	client.clientAttach(socket.id, token, browserVisible);

	// Client sends currently active channel on reconnect,
	// pass it into `open` directly so it is verified and updated if necessary
	if (openChannel) {
		client.open(socket.id, openChannel);

		// If client provided channel passes checks, use it. if client has invalid
		// channel open (or windows like settings) then use last known server active channel
		openChannel = client.attachedClients[socket.id].openChannel || client.lastActiveChannel;
	} else {
		openChannel = client.lastActiveChannel;
	}

	// If no valid active channel, default to the first channel of the first network
	if (!openChannel || openChannel < 0) {
		const firstNetwork = client.networks[0];

		if (firstNetwork && firstNetwork.channels.length > 0) {
			openChannel = firstNetwork.channels[0].id;
		}
	}

	if (Config.values.fileUpload.enable) {
		new Uploader(socket);
	}

	socket.on("disconnect", function () {
		socketEvent("socket:disconnect", client, socket.id);
		dropAssetTickets(socket.id);
		process.nextTick(() => client.clientDetach(socket.id));
	});

	socketEvent("socket:connect", client, socket.id);

	// Any attached socket may call these methods. Handlers authorize the caller's resources.
	let rpcInFlight = 0;
	let rpcBudget = 20;
	let lastRpc = Date.now();
	socket.on("package:rpc", (data) => {
		if (
			!_.isPlainObject(data) ||
			typeof data.pkg !== "string" ||
			data.pkg.length > 214 ||
			typeof data.method !== "string" ||
			data.method.length > 64 ||
			typeof data.id !== "string" ||
			data.id.length > 64
		) {
			return;
		}

		const now = Date.now();
		rpcBudget = Math.min(20, rpcBudget + Math.max(0, now - lastRpc) / 100);
		lastRpc = now;

		if (rpcBudget < 1 || rpcInFlight >= 8) {
			socket.emit("package:rpc:result", {pkg: data.pkg, id: data.id, error: "busy"});
			return;
		}

		rpcBudget--;
		rpcInFlight++;
		void callMethod(client, socket.id, data.pkg, data.method, data.args)
			.then((reply) =>
				socket.emit("package:rpc:result", {pkg: data.pkg, id: data.id, ...reply})
			)
			.catch((err: unknown) => log.error(`Package RPC response failed: ${String(err)}`))
			.finally(() => rpcInFlight--);
	});

	// Profiles and conversation details (a DM's profile panel, the details page)
	const allowAssetTicket = perMinute(120);
	const allowProfile = perMinute(120);
	const allowLinks = perMinute(120);
	const allowPreview = perMinute(240);

	socket.on("package:asset:ticket", (data, ack) => {
		if (typeof ack !== "function") {
			return;
		}

		ack(
			!Config.values.public &&
				_.isPlainObject(data) &&
				typeof data.pkg === "string" &&
				typeof data.path === "string" &&
				allowAssetTicket()
				? issueAssetTicket(client, socket.id, data.pkg, data.path)
				: null
		);
	});

	socket.on("profile:get", (data) => {
		if (!_.isPlainObject(data) || typeof data.nick !== "string") {
			return;
		}

		const found = client.find(Number(data.target));
		const reply = (profile: UserProfile | null) =>
			socket.emit("profile:info", {target: data.target, nick: data.nick, profile});

		if (!found || !allowProfile()) {
			return reply(null);
		}

		client.userIdentLookup
			.profile(found.network, data.nick, data.refresh === true)
			.then(reply)
			.catch(() => reply(null));
	});

	// Every link posted in a conversation: loaded messages (with their
	// previews) and, with message storage, older history
	socket.on("details:links", (data) => {
		if (!_.isPlainObject(data)) {
			return;
		}

		const offset = Math.max(0, Number(data.offset) || 0);
		const found = client.find(Number(data.target));
		const reply = (items: ConversationLink[], more: boolean) =>
			socket.emit("details:links", {target: data.target, offset, items, more});

		if (!found || !allowLinks()) {
			return reply([], false);
		}

		const {network, chan} = found;
		const seen = new Set<string>();
		const items: ConversationLink[] = [];

		const add = (msg: SharedMsg, previews: LinkPreview[] = []) => {
			for (const {link} of findLinksWithSchema(cleanIrcMessage(msg.text || ""))) {
				if (seen.has(link) || items.length >= 500) {
					continue;
				}

				seen.add(link);
				const preview = previews.find((p) => p.link === link && p.type !== "loading");
				items.push({
					url: link,
					msgId: msg.id,
					time: new Date(msg.time).getTime(),
					from: msg.from?.nick || "",
					...(preview ? {preview} : {}),
				});

				if (!preview) {
					offerLink(client, chan, msg, link);
				}
			}
		};

		const loaded = async () => {
			if (offset === 0) {
				for (const msg of [...chan.messages].reverse()) {
					if (msg.type === MessageType.MESSAGE || msg.type === MessageType.ACTION) {
						add(msg, msg.previews);
					}
				}
			}

			if (!client.messageProvider) {
				return false;
			}

			const res = await client.messageProvider.search({
				searchTerm: "://",
				networkUuid: network.uuid,
				channelName: chan.name,
				offset,
			});

			for (const msg of res.results) {
				add(msg);
			}

			return res.results.length >= 100;
		};

		loaded()
			.then((more) => reply(items, more))
			.catch(() => reply(items, false));
	});

	socket.on("details:preview", (data) => {
		if (!_.isPlainObject(data) || typeof data.url !== "string" || data.url.length > 2048) {
			return;
		}

		const target = Number(data.target);
		const found = client.find(target);
		const reply = (preview: LinkPreview | null) =>
			socket.emit("details:preview", {target, url: data.url, preview});

		if (!found) {
			return reply(null);
		}

		// Not the same as having no preview: the client asks again later
		if (!allowPreview()) {
			socket.emit("details:preview", {target, url: data.url, preview: null, busy: true});
			return;
		}

		previewFor(client, found.chan, data.url)
			.then(reply)
			.catch(() => reply(null));
	});

	// GIF picker: the server searches the provider, so browsers never talk to it
	socket.on("gifs:search", (data) => {
		if (
			!_.isPlainObject(data) ||
			typeof data.id !== "string" ||
			data.id.length > 64 ||
			typeof data.q !== "string"
		) {
			return;
		}

		const pos = typeof data.pos === "string" && data.pos.length < 200 ? data.pos : null;
		const reply = (r: {items: Gif[]; next: string | null; error?: string}) =>
			socket.emit("gifs:results", {id: data.id, ...r});

		if (gifProviders().length === 0) {
			return reply({items: [], next: null, error: "GIFs are off on this server"});
		}

		if (!allowGifSearch(client.name)) {
			return reply({items: [], next: null, error: "Too many searches, wait a moment"});
		}

		searchGifs(data.q, pos, data.provider, data.kind === "stickers" ? "stickers" : "gifs")
			.then((page) => reply(page))
			.catch(() => reply({items: [], next: null, error: "GIF search failed"}));
	});

	// GIF picker with rehosting: the browser gets the GIF from here and uploads it
	socket.on("gifs:fetch", (data) => {
		if (
			!_.isPlainObject(data) ||
			typeof data.id !== "string" ||
			data.id.length > 64 ||
			typeof data.url !== "string" ||
			data.url.length > 2048
		) {
			return;
		}

		const fail = (error: string) => socket.emit("gifs:file", {id: data.id, error});

		if (!Config.values.fileUpload.enable) {
			return fail("File uploads are off on this server");
		}

		if (!allowGifSearch(client.name)) {
			return fail("Too many GIFs, wait a moment");
		}

		fetchGifFile(data.url, Uploader.getMaxFileSize())
			.then((file) => socket.emit("gifs:file", {id: data.id, ...file}))
			.catch((err: unknown) => {
				const message =
					err instanceof Error ? err.message : "The GIF couldn't be downloaded";
				log.debug(`GIFs: rehost fetch failed: ${message}`);
				fail(message);
			});
	});

	socket.on("input", (data) => {
		if (_.isPlainObject(data)) {
			client.input(data);
		}
	});

	socket.on("typing", (data) => {
		if (!_.isPlainObject(data)) {
			return;
		}

		const status = data.status;

		if (!VALID_TYPING_STATUSES.has(status)) {
			return;
		}

		const target = client.find(data.target);

		if (!target) {
			return;
		}

		const {network, chan} = target;

		if (chan.type !== ChanType.CHANNEL && chan.type !== ChanType.QUERY) {
			return;
		}

		const irc = network.irc;

		if (!irc || !network.serverOptions.supportsTyping) {
			return;
		}

		if (chan.type === ChanType.QUERY && !network.typingRefusals.canSend(chan.name)) {
			return;
		}

		irc.tagmsg(chan.name, {"+typing": status});

		if (chan.type === ChanType.QUERY) {
			network.typingRefusals.noteSent(chan.name);
		}
	});

	socket.on("more", async (data) => {
		if (_.isPlainObject(data) && typeof data.target === "number") {
			if (!Number.isFinite(data.lastId)) {
				return;
			}

			// Pins lastId to one message, as ids can repeat across restarts
			if (data.lastTime !== undefined && !Number.isFinite(data.lastTime)) {
				delete data.lastTime;
			}

			// Only used as a time anchor for stored history
			if (data.beforeTime !== undefined && !Number.isFinite(data.beforeTime)) {
				delete data.beforeTime;
			}

			const cursor = data.storageCursor;

			if (
				!cursor ||
				!_.isPlainObject(cursor) ||
				!Number.isSafeInteger(cursor.time) ||
				!Number.isSafeInteger(cursor.rowId) ||
				cursor.rowId <= 0
			) {
				delete data.storageCursor;
			}

			const request = Number.isSafeInteger(data.request) ? data.request : undefined;
			let history: Awaited<ReturnType<typeof client.more>>;

			try {
				history = await client.more(data);
			} catch (error) {
				log.error(
					`Failed to load more history: ${error instanceof Error ? error.message : String(error)}`
				);

				// Clears the client's "Loading…". No more history, or the
				// auto-loader would ask again every second while it fails
				socket.emit("more", {
					chan: data.target,
					request,
					messages: [],
					totalMessages: 0,
					hasMore: false,
				});
				return;
			}

			if (history !== null) {
				socket.emit("more", {...history, request});
			}
		}
	});

	// Fetch messages around a specific time (for jumping to search results)
	// Both always answer, so a client waiting on one doesn't wait forever
	socket.on("messages:around", async (data) => {
		if (_.isPlainObject(data)) {
			const result = await client.getMessagesAround(data);

			socket.emit(
				"messages:around",
				result || {
					chan: data.target,
					time: Number.isFinite(data.time) ? data.time : undefined,
					messages: [],
					hasMoreBefore: false,
					hasMoreAfter: false,
				}
			);
		}
	});

	socket.on("msg:parent", async (data) => {
		if (_.isPlainObject(data) && typeof data.msgid === "string") {
			socket.emit("msg:parent", {
				chan: data.target,
				msgid: data.msgid,
				parent: await client.getReplyParent(data),
			});
		}
	});

	socket.on("messages:after", async (data) => {
		if (_.isPlainObject(data)) {
			const result = await client.getMessagesAfter(data);

			socket.emit("messages:after", {
				...(result || {chan: data.target, messages: [], hasMore: false}),
				request: Number.isSafeInteger(data.request) ? data.request : undefined,
			});
		}
	});

	socket.on("network:new", (data) => {
		if (_.isPlainObject(data)) {
			// prevent people from overriding webirc settings or bouncer ownership
			data.uuid = null;
			data.commands = null;
			data.ignoreList = null;
			data.bouncerUuid = undefined;
			data.bouncerNetId = undefined;
			data.bouncerUpstreamHost = undefined;

			client.connectToNetwork(data);
		}
	});

	socket.on("network:get", (data) => {
		if (typeof data !== "string") {
			return;
		}

		const network = _.find(client.networks, {uuid: data});

		if (!network) {
			return;
		}

		socket.emit("network:info", network.exportForEdit());
	});

	socket.on("network:edit", (data) => {
		if (!_.isPlainObject(data)) {
			return;
		}

		const network = _.find(client.networks, {uuid: data.uuid});

		if (!network) {
			return;
		}

		(network as NetworkWithIrcFramework).edit(client, data);
	});

	socket.on("history:clear", (data) => {
		if (_.isPlainObject(data)) {
			client.clearHistory(data);
		}
	});

	if (!Config.values.public) {
		socket.on("bouncer:list", () => {
			socket.emit(
				"bouncer:list",
				client.bouncers.map((b) => b.getFilteredClone(client))
			);
		});

		socket.on("bouncer:add", (data, reply) => {
			if (!_.isPlainObject(data)) {
				return;
			}

			const error = client.addBouncer(data);

			if (typeof reply === "function") {
				reply(error);
			} else if (error) {
				socket.emit("bouncer:error", {message: error});
			}
		});

		socket.on("bouncer:edit", (data, reply) => {
			if (!_.isPlainObject(data) || typeof data.uuid !== "string") {
				return;
			}

			const error = client.editBouncer(data);

			if (typeof reply === "function") {
				reply(error);
			} else if (error) {
				socket.emit("bouncer:error", {uuid: data.uuid, message: error});
			}
		});

		socket.on("bouncer:test", (data) => {
			if (!_.isPlainObject(data) || typeof data.id !== "number") {
				return;
			}

			const id = data.id;

			void client
				.testBouncer(data, (progress) => socket.emit("bouncer:test", {id, ...progress}))
				.then((result) => {
					// Settings that fail validation never start, so nothing was sent yet
					if (result.steps.length === 0) {
						socket.emit("bouncer:test", {id, ...result});
					}
				});
		});

		socket.on("bouncer:remove", (data) => {
			if (!_.isPlainObject(data) || typeof data.uuid !== "string") {
				return;
			}

			client.removeBouncer(data.uuid);
		});

		socket.on("bouncer:add-network", (data) => {
			if (
				!_.isPlainObject(data) ||
				typeof data.bouncerUuid !== "string" ||
				typeof data.host !== "string"
			) {
				return;
			}

			const error = client.addBouncerNetwork(data);

			if (error) {
				socket.emit("bouncer:error", {uuid: data.bouncerUuid, message: error});
			}
		});

		socket.on("bouncer:attach-network", (data) => {
			if (
				!_.isPlainObject(data) ||
				typeof data.bouncerUuid !== "string" ||
				typeof data.netId !== "string"
			) {
				return;
			}

			const error = client.attachBouncerNetwork(data.bouncerUuid, data.netId);

			if (error) {
				socket.emit("bouncer:error", {uuid: data.bouncerUuid, message: error});
			}
		});

		socket.on("bouncer:detach-network", (data) => {
			if (
				!_.isPlainObject(data) ||
				typeof data.bouncerUuid !== "string" ||
				typeof data.netId !== "string"
			) {
				return;
			}

			client.detachBouncerNetwork(data.bouncerUuid, data.netId);
		});

		socket.on("bouncer:change-network", (data) => {
			if (
				!_.isPlainObject(data) ||
				typeof data.bouncerUuid !== "string" ||
				typeof data.netId !== "string"
			) {
				return;
			}

			const error = client.changeBouncerNetwork(data);

			if (error) {
				socket.emit("bouncer:error", {
					uuid: data.bouncerUuid,
					netId: data.netId,
					message: error,
				});
			}
		});
	}

	if (!Config.values.public && !Config.values.ldap.enable && passwordSignInEnabled()) {
		socket.on("change-password", (data) => {
			if (_.isPlainObject(data)) {
				const old = data.old_password;
				const p1 = data.new_password;
				const p2 = data.verify_password;

				if (typeof p1 !== "string" || p1 === "" || p1 !== p2) {
					socket.emit("change-password", {
						error: "",
						success: false,
					});
					return;
				}

				// Counted with sign-in attempts, so a signed-in session can't be
				// used to guess the password at full speed
				const throttle = getLoginThrottle();
				const throttleIp = ipKey(getClientIp(socket));
				const throttleUser = userKey(client.name);
				const retryAfter = throttle.retryAfter([throttleIp, throttleUser]);

				if (retryAfter > 0) {
					socket.emit("change-password", {
						error: "throttled",
						retryAfter,
						success: false,
					});
					return;
				}

				throttle.attempt([throttleIp, throttleUser]);

				Helper.password
					.compare(typeof old === "string" ? old : "", client.config.password)
					.then((matching) => {
						if (!matching) {
							socket.emit("change-password", {
								error: "password_incorrect",
								success: false,
							});
							return;
						}

						throttle.succeed(throttleIp, throttleUser);

						return Helper.password.hash(p1).then((hash) =>
							client.setPassword(hash, (success: boolean) => {
								if (success) {
									// Whoever knew the old password may still be signed in
									// elsewhere: keep only the session that changed it
									signOutOtherSessions();
								}

								socket.emit("change-password", {
									success: success,
									error: success ? undefined : "update_failed",
								});
							})
						);
					})
					.catch((error: Error) => {
						log.error(`Error while checking users password. Error: ${error.message}`);
						socket.emit("change-password", {
							error: "update_failed",
							success: false,
						});
					});
			}
		});
	}

	if (passkeysEnabled()) {
		bindPasskeyAccountEvents(socket, client);
	}

	if (!Config.values.public) {
		bindOidcAccountEvents(socket, client);
	}

	socket.on("open", (data) => {
		client.open(socket.id, data);
	});

	socket.on("window:visible", (visible) => {
		setBrowserVisible(client, socket.id, visible === true);
	});

	socket.on("sort:networks", (data) => {
		if (!_.isPlainObject(data)) {
			return;
		}

		if (!Array.isArray(data.order)) {
			return;
		}

		client.sortNetworks(data.order);
	});

	socket.on("sort:channels", (data) => {
		if (!_.isPlainObject(data)) {
			return;
		}

		if (!Array.isArray(data.order) || typeof data.network !== "string") {
			return;
		}

		client.sortChannels(data.network, data.order);
	});

	socket.on("names", (data) => {
		if (_.isPlainObject(data)) {
			client.names(data);
		}
	});

	socket.on("changelog", () => {
		Promise.all([changelog.fetch(), packages.outdated()])
			.then(([changelogData, packageUpdate]) => {
				changelogData.packages = packageUpdate;
				changelogData.packageUpdates = packageUpdate ? packages.getOutdated() : [];
				socket.emit("changelog", changelogData);
			})
			.catch((error: Error) => {
				log.error(`Error while fetching changelog. Error: ${error.message}`);
				// Reply anyway so the client shows an error instead of waiting
				socket.emit("changelog", {
					current: {
						prerelease: false,
						version: `v${Helper.getVersionNumber()}`,
						url: "",
					},
					expiresAt: -1,
				});
			});
	});

	// In public mode only one client can be connected,
	// so there's no need to handle msg:preview:toggle
	if (!Config.values.public) {
		socket.on("msg:preview:fetch", (data) => {
			if (_.isPlainObject(data)) {
				void client.fetchLinkPreview(data);
			}
		});

		socket.on("msg:preview:toggle", (data) => {
			if (!_.isPlainObject(data)) {
				return;
			}

			const networkAndChan = client.find(data.target);
			const newState = Boolean(data.shown);

			if (!networkAndChan) {
				return;
			}

			// Process multiple message at once for /collapse and /expand commands
			if (Array.isArray(data.messageIds)) {
				for (const msgId of data.messageIds) {
					const message = networkAndChan.chan.findMessage(msgId);

					if (message) {
						for (const preview of message.previews) {
							preview.shown = newState;
						}
					}
				}

				return;
			}

			const message = data.msgId ? networkAndChan.chan.findMessage(data.msgId) : null;

			if (!message) {
				return;
			}

			const preview = data.link ? message.findPreview(data.link) : null;

			if (preview) {
				preview.shown = newState;
			}
		});
	}

	socket.on("mentions:get", () => {
		socket.emit("mentions:list", client.mentions);
	});

	socket.on("mentions:dismiss", (msgId) => {
		if (typeof msgId !== "number") {
			return;
		}

		const index = client.mentions.findIndex((m) => m.msgId === msgId);

		// Already dismissed in another tab, or dropped as too old
		if (index !== -1) {
			client.mentions.splice(index, 1);
		}
	});

	socket.on("mentions:dismiss_all", () => {
		client.mentions = [];
	});

	// Ident and hostname of a user, for a tracker profile link that needs
	// them. Always answers, so a client waiting on it doesn't wait forever.
	socket.on("metadata:lookup", (data) => {
		if (!_.isPlainObject(data) || typeof data.nick !== "string") {
			return;
		}

		const network = client.networks.find((n) => n.uuid === data.network);

		if (network) {
			lookupUser(client, network, data.nick);
		}
	});

	socket.on("tracker:user", (data) => {
		if (!_.isPlainObject(data) || typeof data.nick !== "string") {
			return;
		}

		const {target, nick} = data;
		const networkAndChan = client.find(target);
		// Answered on any of the user's networks: a tracker they added in
		// their settings may need it, and it tells them nothing a /whois
		// wouldn't. The lookup itself only takes nick-like input and a few
		// requests at a time.
		const lookup = networkAndChan
			? client.userIdentLookup.lookup(networkAndChan.network, nick)
			: Promise.resolve(null);

		void lookup.then((user) => {
			socket.emit("tracker:user", {target, nick, ...(user ?? {})});
		});
	});

	if (!Config.values.public) {
		socket.on("push:register", (subscription) => {
			if (!Object.prototype.hasOwnProperty.call(client.config.sessions, token)) {
				return;
			}

			const registration = client.registerPushSubscription(
				client.config.sessions[token],
				subscription
			);

			if (registration) {
				void client.manager.webPush.pushSingle(client, registration, {
					type: "notification",
					timestamp: Date.now(),
					title: "The Lounge",
					body: "🚀 Push notifications have been enabled",
				});
			}
		});

		socket.on("push:unregister", () => client.unregisterPushSubscription(token));
	}

	function sendSessionList() {
		// TODO: this should use the ClientSession type currently in client
		const sessions = _.map(client.config.sessions, (session, sessionToken) => {
			return {
				current: sessionToken === token,
				active: _.reduce(
					client.attachedClients,
					(count, attachedClient) =>
						count + (attachedClient.token === sessionToken ? 1 : 0),
					0
				),
				lastUse: session.lastUse,
				ip: session.ip,
				agent: session.agent,
				token: sessionToken, // TODO: Ideally don't expose actual tokens to the client
			};
		});

		socket.emit("sessions:list", sessions);
	}

	socket.on("sessions:get", sendSessionList);

	if (!Config.values.public) {
		socket.on("setting:set", (newSetting) => {
			if (!_.isPlainObject(newSetting)) {
				return;
			}

			if (
				typeof newSetting.value === "object" ||
				typeof newSetting.name !== "string" ||
				newSetting.name[0] === "_" ||
				serverOwnedSettings.has(newSetting.name)
			) {
				return;
			}

			// Kept small, it is sent to every client of the user and saved with them
			if (
				newSetting.name === userTrackersSetting &&
				(typeof newSetting.value !== "string" ||
					newSetting.value.length > userTrackerLimits.storedLength)
			) {
				return;
			}

			// Theme options are checked against the installed themes' declared options
			if (newSetting.name === "themeOptions") {
				const clean = sanitizeThemeOptionsSetting(newSetting.value, (name) => {
					const theme = themes.getByName(name);
					return theme ? theme.options || {} : undefined;
				});

				if (clean === null) {
					return;
				}

				newSetting.value = clean;
			}

			if (
				(newSetting.name === "userStyles" && !isValidUserStyles(newSetting.value)) ||
				(newSetting.name === "networkStyles" && !isValidNetworkStyles(newSetting.value)) ||
				(newSetting.name === "channelCategories" &&
					!isValidChannelCategories(newSetting.value)) ||
				(newSetting.name === "userActions" && !isValidUserActions(newSetting.value))
			) {
				return;
			}

			if (
				(newSetting.name === previewBlockSettings.domains ||
					newSetting.name === previewBlockSettings.nicks ||
					newSetting.name === "highlightIgnoreNicks") &&
				(typeof newSetting.value !== "string" ||
					newSetting.value.length > previewBlockMaxLength)
			) {
				return;
			}

			if (newSetting.name === previewsPerMessage.name) {
				newSetting.value = clampPreviewsPerMessage(newSetting.value);
			}

			// We do not need to do write operations and emit events if nothing changed.
			if (client.config.clientSettings[newSetting.name] !== newSetting.value) {
				client.config.clientSettings[newSetting.name] = newSetting.value;

				// Pass the setting to all clients.
				client.emit("setting:new", {
					name: newSetting.name,
					value: newSetting.value,
				});

				client.save();

				if (
					newSetting.name === "highlights" ||
					newSetting.name === "highlightExceptions" ||
					newSetting.name === "highlightIgnoreNicks"
				) {
					client.compileCustomHighlights();
				} else if (newSetting.name === "awayMessage") {
					if (typeof newSetting.value !== "string") {
						newSetting.value = "";
					}

					client.awayMessage = newSetting.value as string;
				} else if (
					(newSetting.name === METADATA_AVATARS_SETTING ||
						newSetting.name === METADATA_EXPERIMENT) &&
					metadataEnabled(client)
				) {
					// Turned on, or avatars come or go: the browsers get every network's
					// metadata (again), which they need before they take updates
					client.networks.forEach((network) =>
						client.emit("metadata:state", metadataState(client, network))
					);
				}
			}
		});

		socket.on("setting:get", () => {
			if (!Object.prototype.hasOwnProperty.call(client.config, "clientSettings")) {
				socket.emit("setting:all", {});
				return;
			}

			const clientSettings = client.config.clientSettings;
			socket.emit("setting:all", clientSettings);
		});

		// Packages' client module storage (api.storage), for installed packages only
		socket.on("package:storage:get", () => {
			const all = client.config.packageStorage || {};
			socket.emit(
				"package:storage:all",
				Object.fromEntries(Object.entries(all).filter(([pkg]) => packages.getPackage(pkg)))
			);
		});

		socket.on("package:storage:set", (data, ack) => {
			const reply = typeof ack === "function" ? ack : undefined;

			if (
				!_.isPlainObject(data) ||
				typeof data.pkg !== "string" ||
				!packages.getPackage(data.pkg)
			) {
				reply?.({ok: false, error: "unavailable"});
				return;
			}

			const all = client.config.packageStorage || {};
			const next = setPackageStorage(all[data.pkg], data.key, data.value);

			if (!next) {
				reply?.({ok: false, error: "invalid-or-over-quota"});
				return;
			}

			client.config.packageStorage = {...all, [data.pkg]: next};

			if (Object.keys(next).length === 0) {
				delete client.config.packageStorage[data.pkg];
			}

			client.save();
			client.emit("package:storage:changed", {
				pkg: data.pkg,
				key: data.key,
				value: next[data.key] ?? null,
			});
			reply?.({ok: true});
		});

		// The site icon of a network's domain, for themes that draw networks as icons
		socket.on("network:favicon", (data) => {
			const network =
				_.isPlainObject(data) && typeof data.uuid === "string"
					? client.networks.find((n) => n.uuid === data.uuid)
					: undefined;

			if (!network) {
				return;
			}

			void faviconFor(network.getSiteHost() ?? "", data.refresh === true).then((dataUrl) =>
				socket.emit("network:favicon", {uuid: network.uuid, dataUrl})
			);
		});

		// The search this connection waits for; an older one still running
		// stops at its next batch
		let currentSearch: {id: number} | null = null;

		socket.on("search", async (request) => {
			// The storage search calls string methods on these; a bad value
			// would reject the promise, and nothing handles that rejection
			if (
				!_.isPlainObject(request) ||
				!Number.isSafeInteger(request.id) ||
				typeof request.searchTerm !== "string" ||
				typeof request.networkUuid !== "string" ||
				typeof request.channelName !== "string" ||
				!isSearchCursor(request.cursor)
			) {
				return;
			}

			const {id} = request;
			const activeSearch = {id};
			currentSearch = activeSearch;
			const cancelled = () => currentSearch !== activeSearch || socket.disconnected;
			const answer = (chunk: Omit<SearchResultsChunk, "id">) =>
				socket.emit("search:results", {id, ...chunk});

			if (client.storageUnavailable) {
				currentSearch = null;
				answer({results: [], done: true, cursor: null, error: "storage-unavailable"});
				return;
			}

			try {
				const cursor = await client.searchStream(
					{
						searchTerm: request.searchTerm,
						networkUuid: request.networkUuid,
						channelName: request.channelName,
						cursor: request.cursor,
					},
					(results) => answer({results, done: false, cursor: null}),
					cancelled
				);

				if (!cancelled()) {
					answer({results: [], done: true, cursor});
				}
			} catch (err) {
				if (!cancelled()) {
					log.error(`Search failed for ${client.name}: ${String(err)}`);
					answer({
						results: [],
						done: true,
						cursor: null,
						error: client.storageUnavailable ? "storage-unavailable" : "search-failed",
					});
				}
			} finally {
				if (currentSearch === activeSearch) {
					currentSearch = null;
				}
			}
		});

		socket.on("search:cancel", (id) => {
			if (currentSearch?.id === id) {
				currentSearch = null;
			}
		});

		socket.on("mute:change", (data) => {
			if (!_.isPlainObject(data) || typeof data.target !== "number") {
				return;
			}

			const target = data.target;
			const setMutedTo = Boolean(data.setMutedTo);
			const networkAndChan = client.find(target);

			if (!networkAndChan) {
				return;
			}

			const {chan, network} = networkAndChan;

			network.setMuteStatus(chan, setMutedTo);

			for (const attachedClient of Object.keys(client.attachedClients)) {
				manager!.sockets.in(attachedClient).emit("mute:changed", {
					target,
					status: setMutedTo,
				});
			}

			client.save();
		});

		socket.on("pin:change", (data) => {
			if (
				!_.isPlainObject(data) ||
				typeof data.target !== "number" ||
				typeof data.setPinnedTo !== "boolean"
			) {
				return;
			}

			const {target, setPinnedTo} = data;
			const networkAndChan = client.find(target);

			if (!networkAndChan) {
				return;
			}

			const {chan} = networkAndChan;

			// Only allow pinning queries
			if (chan.type !== ChanType.QUERY) {
				return;
			}

			chan.pinned = setPinnedTo;

			for (const attachedClient of Object.keys(client.attachedClients)) {
				manager!.sockets.in(attachedClient).emit("pin:changed", {
					target,
					status: setPinnedTo,
				});
			}

			client.save();
		});
	}

	// Forgets the session and disconnects its browsers; the caller saves
	function signOutSession(tokenToSignOut: string) {
		delete client.config.sessions[tokenToSignOut];

		_.forOwn(client.attachedClients, (attachedClient, socketId) => {
			if (attachedClient.token !== tokenToSignOut) {
				return;
			}

			const socketToRemove = manager!.sockets.of("/").sockets.get(socketId);

			socketToRemove?.emit("sign-out");
			socketToRemove?.disconnect();
		});
	}

	// Keeps only the session this socket belongs to
	function signOutOtherSessions() {
		const others = Object.keys(client.config.sessions).filter(
			(sessionToken) => sessionToken !== token
		);

		if (others.length === 0) {
			return;
		}

		others.forEach(signOutSession);
		client.save();
		sendSessionList();
	}

	socket.on("sessions:sign-out-others", signOutOtherSessions);

	socket.on("sign-out", (tokenToSignOut) => {
		// If no token provided, sign same client out
		if (!tokenToSignOut || typeof tokenToSignOut !== "string") {
			tokenToSignOut = token;
		}

		if (!Object.prototype.hasOwnProperty.call(client.config.sessions, tokenToSignOut)) {
			return;
		}

		signOutSession(tokenToSignOut);
		client.save();

		// Do not send updated session list if user simply logs out
		if (tokenToSignOut !== token) {
			sendSessionList();
		}
	});

	// socket.join is a promise depending on the adapter.
	void socket.join(client.id);

	const sendInitEvent = (tokenToSend?: string) => {
		socket.emit("init", {
			active: openChannel,
			networks: client.networks.map((network) =>
				network.getFilteredClone(openChannel, lastMessage)
			),
			bouncers: client.bouncers.map((bouncer) => bouncer.getFilteredClone(client)),
			token: tokenToSend,
			user: Config.values.public ? undefined : client.name,
			storageUnavailable: client.storageUnavailable,
		});
		socket.emit("storage:write-status", client.storageWriteStatus);
		socket.emit("commands", inputs.getCommands());

		if (metadataEnabled(client)) {
			client.networks.forEach((network) =>
				socket.emit("metadata:state", metadataState(client, network))
			);
		}
	};

	if (Config.values.public) {
		sendInitEvent();
	} else if (!token) {
		client.generateToken((newToken) => {
			token = client.calculateTokenHash(newToken);

			// generateToken is asynchronous, so the socket may have disconnected while it
			// was running, in which case clientDetach has already removed the attached
			// client. There is nothing left to hand the token to: the session would record
			// a connection that is gone and sendInitEvent would emit into a closed socket.
			const attachedClient = client.attachedClients[socket.id];

			if (!attachedClient) {
				return;
			}

			attachedClient.token = token;

			client.updateSession(token, getClientIp(socket), socket.request);
			sendInitEvent(newToken);
		});
	} else {
		client.updateSession(token, getClientIp(socket), socket.request);
		sendInitEvent();
	}
}

/**
 * Applies the side effects of a config reload: settings that are read once
 * and kept need their new value handed over, and open sessions get the new
 * client configuration.
 */
function applyConfigReload(result: ReloadResult) {
	if (!result.ok || result.changed.length === 0) {
		return;
	}

	if (["passkeys", "oidc", "passwordSignIn"].some((key) => result.changed.includes(key))) {
		checkSignInConfig();
	}

	if (result.changed.includes("theme")) {
		const theme = themes.getByName(Config.values.theme);
		Config.values.themeColor = theme?.themeColor || Config.getManifestThemeColor();
	}

	if (result.changed.includes("loginThrottle") && loginThrottle) {
		loginThrottle.options = Config.values.loginThrottle;
	}

	if (!manager) {
		return;
	}

	for (const client of manager.clients) {
		if (result.changed.includes("storagePolicy")) {
			client.applyStoragePolicy();
		}

		if (Object.keys(client.attachedClients).length > 0) {
			client.emit("configuration", getClientConfiguration());
		}
	}
}

function getClientConfiguration(): SharedConfiguration | LockedSharedConfiguration {
	const common = {
		fileUpload: Config.values.fileUpload.enable,
		gifs: gifProviders(),
		ldapEnabled: Config.values.ldap.enable,
		passkeys: passkeysEnabled(),
		passwordSignIn: passwordSignInEnabled(),
		oidc: oidcEnabled() ? {name: Config.values.oidc.name || "SSO"} : undefined,
		isUpdateAvailable: changelog.isUpdateAvailable,
		applicationServerKey: manager!.webPush.vapidKeys!.publicKey,
		version: Helper.getVersionNumber(),
		gitCommit: Helper.getGitCommit(),
		// Whether each theme's recommended packages are installed here
		themes: themes.getAll().map((theme) =>
			theme.recommends
				? {
						...theme,
						recommends: theme.recommends.map((r) => ({
							...r,
							installed: Boolean(packages.getPackage(r.name)),
						})),
					}
				: theme
		),
		packageModules: packages.getClientModules(),
		plugins: packages.getLoadedPlugins(),
		defaultTheme: Config.values.theme,
		public: Config.values.public,
		useHexIp: Config.values.useHexIp,
		prefetch: Config.values.prefetch,
		// So the client hides previews saved before a link was blocked
		prefetchBlocklist: {
			domains: parseBlockEntries(Config.values.prefetchBlocklist?.domains),
			nicks: parseBlockEntries(Config.values.prefetchBlocklist?.nicks),
		},
		youtubeEmbed: youtube.embedAllowed(),
		fileUploadMaxFileSize: Uploader ? Uploader.getMaxFileSize() : undefined, // TODO can't be undefined?
		allowFileUploadBackendSelection: Config.values.allowFileUploadBackendSelection,
		maskFileHost: Config.values.maskFileHost,
		generation: Config.generation,
	};

	const defaultsOverride = {
		nick: Config.getDefaultNick(), // expand the number part

		// TODO: this doesn't seem right, if the client needs this as a buffer
		// the client ought to add it on its own
		sasl: "",
		saslAccount: "",
		saslPassword: "",
	};

	if (!Config.values.lockNetwork) {
		const defaults: ConfigNetDefaults = {
			..._.clone(Config.values.defaults),
			...defaultsOverride,
		};
		const result: SharedConfiguration = {
			...common,
			defaults: defaults,
			lockNetwork: Config.values.lockNetwork,
		};
		return result;
	}

	// Only send defaults that are visible on the client
	const defaults: LockedConfigNetDefaults = {
		..._.omit(Config.values.defaults, ["host", "port", "tls", "rejectUnauthorized"]),
		...defaultsOverride,
	};

	const result: LockedSharedConfiguration = {
		...common,
		lockNetwork: Config.values.lockNetwork,
		defaults: defaults,
	};

	return result;
}

/**
 * socket.io runs event handlers from process.nextTick, so an exception thrown
 * by one is never caught and stops the whole server, for every user. One
 * malformed event from a browser must not do that: wrap every handler later
 * registered on this socket, log what went wrong and drop the event.
 */
export function catchHandlerErrors(socket: Socket) {
	const on = socket.on.bind(socket) as (
		event: string,
		handler: (...args: unknown[]) => unknown
	) => Socket;

	const report = (event: string, error: unknown) => {
		const detail = error instanceof Error ? error.stack || error.message : String(error);
		log.error(`Socket event "${event}" from ${getClientIp(socket)} failed: ${detail}`);
	};

	socket.on = function (event: string, handler: (...args: unknown[]) => unknown) {
		const wrapper = function (this: Socket, ...args: unknown[]) {
			try {
				const result = handler.apply(this, args);

				if (result instanceof Promise) {
					result.catch((error) => report(event, error));
				}
			} catch (error) {
				report(event, error);
			}
		};

		// EventEmitter matches a listener's .listener in off() and listeners(),
		// so off(event, handler) still removes it and once() can remove itself
		return on(event, Object.assign(wrapper, {listener: handler}));
	} as Socket["on"];
}

function performAuthentication(this: Socket, data: AuthPerformData) {
	if (!_.isPlainObject(data)) {
		return;
	}

	let client: Client | undefined;
	let token: string;

	const finalInit = () => {
		let lastMessage = -1;

		if (data && "lastMessage" in data && data.lastMessage) {
			lastMessage = data.lastMessage;
		}

		// TODO: bonkers, but for now good enough until we rewrite the logic properly
		// initializeClient will check for if(openChannel) and as 0 is falsey it does the fallback...
		let openChannel = 0;

		if (data && "openChannel" in data && data.openChannel) {
			openChannel = data.openChannel;
		}

		// TODO: remove this once the logic is cleaned up
		if (!client) {
			throw new Error("finalInit called with undefined client, this is a bug");
		}

		const visible =
			data && "visible" in data && typeof data.visible === "boolean"
				? data.visible
				: undefined;

		initializeClient(this, client, token, lastMessage, openChannel, visible);
	};

	const initClient = () => {
		if (!client) {
			throw new Error("initClient called with undefined client");
		}

		// A client that reconnects keeps the configuration it has. One that
		// missed a config reload while away gets it from the reload's count.
		if (
			data &&
			(!("hasConfig" in data) ||
				!data.hasConfig ||
				data.configGeneration !== Config.generation)
		) {
			this.emit("configuration", getClientConfiguration());

			this.emit(
				"push:issubscribed",
				token && client.config.sessions[token].pushSubscription ? true : false
			);
		}

		const clientIP = getClientIp(this);

		client.config.browser = {
			ip: clientIP,
			isSecure: getClientSecure(this),
			language: getClientLanguage(this),
		};

		// If webirc is enabled perform reverse dns lookup
		if (Config.values.webirc === null) {
			return finalInit();
		}

		const cb_client = client; // ensure that TS figures out that client can't be nil
		reverseDnsLookup(clientIP, (hostname) => {
			cb_client.config.browser!.hostname = hostname;

			finalInit();
		});
	};

	if (Config.values.public) {
		client = new Client(manager!);
		client.connect();
		manager!.clients.push(client);

		const cb_client = client; // ensure TS can see we never have a nil client
		this.on("disconnect", () => {
			manager!.clients = _.without(manager!.clients, cb_client);
			void cb_client.quit().catch((err: unknown) => log.error(String(err)));
		});

		initClient();

		return;
	}

	if ("oidc" in data) {
		const signedIn = oidcAuthentication(this, data.oidc);

		if (signedIn) {
			client = signedIn;
			initClient();
		}

		return;
	}

	if ("passkey" in data) {
		void passkeyAuthentication(this, data.passkey).then((signedIn) => {
			if (!signedIn) {
				return;
			}

			client = signedIn;
			initClient();
		});
		return;
	}

	if (typeof data.user !== "string") {
		return;
	}

	const authCallback = (success: boolean) => {
		// Authorization failed
		if (!success) {
			if (!client) {
				log.warn(
					`Authentication for non existing user attempted from ${colors.bold(
						getClientIp(this)
					)}`
				);
			} else {
				log.warn(
					`Authentication failed for user ${colors.bold(data.user)} from ${colors.bold(
						getClientIp(this)
					)}`
				);
			}

			this.emit("auth:failed");
			return;
		}

		// If authorization succeeded but there is no loaded user,
		// load it and find the user again (this happens with LDAP)
		if (!client) {
			client = manager!.loadUser(data.user);

			if (!client) {
				throw new Error(`authCallback: ${data.user} not found after second lookup`);
			}
		}

		initClient();
	};

	client = manager!.findClient(data.user);

	// We have found an existing user and client has provided a token
	if (client && "token" in data && data.token) {
		const providedToken = client.calculateTokenHash(data.token);

		if (Object.prototype.hasOwnProperty.call(client.config.sessions, providedToken)) {
			token = providedToken;

			authCallback(true);
			return;
		}
	}

	if (!passwordSignInEnabled()) {
		log.warn(`Password sign-in for ${colors.bold(data.user)} refused: it is turned off`);
		this.emit("auth:failed");
		return;
	}

	if (!("user" in data && "password" in data)) {
		log.warn("performAuthentication: callback data has no user or no password");
		authCallback(false);
		return;
	}

	if (!manager) {
		log.error("performAuthentication: ClientManager not initialized");
		authCallback(false);
		return;
	}

	const clientManager = manager;
	const clientIp = getClientIp(this);
	const throttleIp = ipKey(clientIp);
	const throttleUser = userKey(data.user);
	const throttle = getLoginThrottle();
	const retryAfter = throttle.retryAfter([throttleIp, throttleUser]);

	if (retryAfter > 0) {
		log.warn(
			`Sign-in for ${colors.bold(data.user)} from ${colors.bold(
				clientIp
			)} throttled, retry in ${retryAfter}s`
		);
		this.emit("auth:failed", {retryAfter});
		return;
	}

	throttle.attempt([throttleIp, throttleUser]);

	void Auth.initialize().then(() => {
		// Perform password checking
		Auth.auth(clientManager, client, data.user, data.password, (success: boolean) => {
			if (success) {
				throttle.succeed(throttleIp, throttleUser);

				if (passkeyRequired()) {
					// LDAP users may not be loaded yet
					client ??= clientManager.loadUser(data.user);

					if (client) {
						void startSecondFactor(this, client, () => authCallback(true));
						return;
					}
				}
			}

			authCallback(success);
		});
	});
}

function reverseDnsLookup(ip: string, callback: (hostname: string) => void) {
	// node can throw, even if we provide valid input based on the DNS server
	// returning SERVFAIL it seems: https://github.com/thelounge/thelounge/issues/4768
	// so we manually resolve with the ip as a fallback in case something fails
	try {
		dns.reverse(ip, (reverseErr, hostnames) => {
			if (reverseErr || hostnames.length < 1) {
				return callback(ip);
			}

			dns.resolve(
				hostnames[0],
				net.isIP(ip) === 6 ? "AAAA" : "A",
				(resolveErr, resolvedIps) => {
					// TODO: investigate SoaRecord class
					if (!Array.isArray(resolvedIps)) {
						return callback(ip);
					}

					if (resolveErr || resolvedIps.length < 1) {
						return callback(ip);
					}

					for (const resolvedIp of resolvedIps) {
						if (ip === resolvedIp) {
							return callback(hostnames[0]);
						}
					}

					return callback(ip);
				}
			);
		});
	} catch (err) {
		log.error(`failed to resolve rDNS for ${ip}, using ip instead`, String(err));
		setImmediate(callback, ip); // makes sure we always behave asynchronously
	}
}

function passkeySignInOptions(this: Socket) {
	const rp = passkeysEnabled() ? getRelyingParty(this) : null;

	if (!rp) {
		this.emit("auth:passkey:options", {error: "unavailable"});
		return;
	}

	void passkeys
		.authenticationOptions(rp)
		.then((options) => {
			passkeyChallenges.set(this.id, "authenticate", options.challenge);
			this.emit("auth:passkey:options", {options});
		})
		.catch((err: unknown) => {
			log.error(`Failed to create passkey options: ${String(err)}`);
			this.emit("auth:passkey:options", {error: "unavailable"});
		});
}

// Resolves to the signed-in client, or null after telling the browser it failed.
// Failures count against the IP only: no name was given.
async function passkeyAuthentication(socket: Socket, response: unknown): Promise<Client | null> {
	const clientIp = getClientIp(socket);
	const throttleIp = ipKey(clientIp);
	const throttle = getLoginThrottle();
	const challenge = passkeyChallenges.take(socket.id, "authenticate");
	const rp = getRelyingParty(socket);

	if (!passkeysEnabled() || !manager || !rp || !challenge) {
		socket.emit("auth:failed");
		return null;
	}

	const retryAfter = throttle.retryAfter([throttleIp]);

	if (retryAfter > 0) {
		log.warn(
			`Passkey sign-in from ${colors.bold(clientIp)} throttled, retry in ${retryAfter}s`
		);
		socket.emit("auth:failed", {retryAfter});
		return null;
	}

	throttle.attempt([throttleIp]);

	let client: Client | null = null;

	if (passkeys.isAuthenticationResponse(response)) {
		try {
			client = await passkeys.verifyAuthentication(manager.clients, response, challenge, rp);
		} catch (err: unknown) {
			log.warn(`Passkey sign-in from ${colors.bold(clientIp)} rejected: ${String(err)}`);
		}
	}

	if (!client) {
		log.warn(`Passkey sign-in failed from ${colors.bold(clientIp)}`);
		socket.emit("auth:failed");
		return null;
	}

	throttle.succeed(throttleIp, userKey(client.name));
	// Written now, not debounced: the counter guards against cloned keys
	manager.saveUser(client);
	log.info(`User ${colors.bold(client.name)} signed in with a passkey from ${clientIp}`);
	return client;
}

// After the password, either confirm with one of the user's passkeys or,
// if they have none yet, add one now
async function startSecondFactor(socket: Socket, client: Client, done: () => void) {
	const rp = getRelyingParty(socket);

	if (!rp) {
		socket.emit("auth:failed");
		return;
	}

	const owned = client.config.passkeys || [];
	const key = "second:" + socket.id;

	try {
		if (owned.length > 0) {
			const options = await passkeys.authenticationOptions(rp, owned);
			passkeyChallenges.set(key, "authenticate", options.challenge);
			secondFactorPending.set(socket.id, {client, done});
			socket.emit("auth:passkey:required", {verify: options});
		} else {
			const options = await passkeys.registrationOptions(client, rp);
			passkeyChallenges.set(key, "register", options.challenge);
			secondFactorPending.set(socket.id, {client, done});
			socket.emit("auth:passkey:required", {enroll: options});
		}
	} catch (err: unknown) {
		log.error(`Failed to create passkey options: ${String(err)}`);
		socket.emit("auth:failed");
	}
}

function deviceName(socket: Socket) {
	const ua = new UAParser(socket.request.headers["user-agent"]).getResult();
	return [ua.browser.name, ua.os.name].filter(Boolean).join(" on ") || "Passkey";
}

function passkeySecondFactor(this: Socket, response: unknown) {
	const pending = secondFactorPending.get(this.id);
	secondFactorPending.delete(this.id);
	const key = "second:" + this.id;
	const rp = getRelyingParty(this);
	const clientIp = getClientIp(this);

	const fail = (reason: string) => {
		passkeyChallenges.delete(key);
		log.warn(
			`Passkey step for ${pending?.client.name ?? "unknown user"} from ${clientIp} failed: ${reason}`
		);
		this.emit("auth:failed");
	};

	if (!pending || !rp || !manager) {
		return fail("nothing pending");
	}

	const {client, done} = pending;
	const clientManager = manager;

	if (passkeys.isAuthenticationResponse(response)) {
		const challenge = passkeyChallenges.take(key, "authenticate");

		if (!challenge) {
			return fail("expired");
		}

		passkeys
			.verifyAuthentication([client], response, challenge, rp)
			.then((verified) => {
				if (!verified) {
					return fail("not this user's passkey");
				}

				clientManager.saveUser(client);
				done();
			})
			.catch((err: unknown) => fail(String(err)));
		return;
	}

	if (passkeys.isRegistrationResponse(response)) {
		const challenge = passkeyChallenges.take(key, "register");

		if (!challenge) {
			return fail("expired");
		}

		passkeys
			.verifyRegistration(client, response, challenge, rp, deviceName(this))
			.then((stored) => {
				if (!stored) {
					return fail("passkey not accepted");
				}

				clientManager.saveUser(client);
				log.info(
					`User ${colors.bold(client.name)} added passkey "${stored.name}" at sign-in`
				);
				done();
			})
			.catch((err: unknown) => fail(String(err)));
		return;
	}

	fail("bad response");
}

// What adding a passkey asks for first, so a stolen session can't add its
// own: the password while password sign-in is on, else an existing passkey
function confirmMode(client: Client): "password" | "passkey" | "none" {
	if (passwordSignInEnabled() && (Config.values.ldap.enable || !!client.config.password)) {
		return "password";
	}

	return client.config.passkeys?.length ? "passkey" : "none";
}

function confirmPassword(socket: Socket, client: Client, password: unknown) {
	return new Promise<{ok: boolean; retryAfter?: number}>((resolve) => {
		if (typeof password !== "string" || password === "" || !manager) {
			return resolve({ok: false});
		}

		const throttle = getLoginThrottle();
		const keys = [ipKey(getClientIp(socket)), userKey(client.name)];
		const retryAfter = throttle.retryAfter(keys);

		if (retryAfter > 0) {
			return resolve({ok: false, retryAfter});
		}

		throttle.attempt(keys);
		const clientManager = manager;

		void Auth.initialize().then(() => {
			Auth.auth(clientManager, client, client.name, password, (success: boolean) => {
				if (success) {
					throttle.succeed(keys[0], keys[1]);
				}

				resolve({ok: success});
			});
		});
	});
}

type ConfirmReply = {
	confirm?: Awaited<ReturnType<typeof passkeys.authenticationOptions>>;
	error?: "password_incorrect" | "passkey_incorrect" | "throttled" | "unavailable";
	retryAfter?: number;
};

// Resolves true once the user has proved it's them, as confirmMode() asks.
// Otherwise it sends the reply (an error, or a request to confirm with a
// passkey) and resolves false.
async function confirmIdentity(
	socket: Socket,
	client: Client,
	data: unknown,
	rp: passkeys.RelyingParty | null,
	reply: (data: ConfirmReply) => void
): Promise<boolean> {
	const input = _.isPlainObject(data) ? (data as Record<string, unknown>) : {};
	const mode = confirmMode(client);
	const challengeKey = "account:" + socket.id;

	if (mode === "password") {
		const {ok, retryAfter} = await confirmPassword(socket, client, input.password);

		if (!ok) {
			reply({error: retryAfter ? "throttled" : "password_incorrect", retryAfter});
		}

		return ok;
	}

	if (mode === "passkey") {
		if (!rp || !passkeysEnabled()) {
			reply({error: "unavailable"});
			return false;
		}

		if (input.assertion === undefined) {
			const confirmOptions = await passkeys.authenticationOptions(rp, client.config.passkeys);
			passkeyChallenges.set(challengeKey, "authenticate", confirmOptions.challenge);
			reply({confirm: confirmOptions});
			return false;
		}

		const challenge = passkeyChallenges.take(challengeKey, "authenticate");
		let verified: Client | null = null;

		if (challenge && passkeys.isAuthenticationResponse(input.assertion)) {
			verified = await passkeys
				.verifyAuthentication([client], input.assertion, challenge, rp)
				.catch(() => null);
		}

		if (!verified) {
			reply({error: "passkey_incorrect"});
			return false;
		}

		manager!.saveUser(client);
	}

	return true;
}

// Whether the user can still sign in once their OIDC link is gone
function canSignInWithoutOidc(client: Client) {
	return (
		(passwordSignInEnabled() && (Config.values.ldap.enable || !!client.config.password)) ||
		(passkeysEnabled() && !!client.config.passkeys?.length)
	);
}

function oidcStatus(client: Client) {
	return {
		linked: !!client.config.oidcSubject,
		confirm: confirmMode(client),
		canUnlink: canSignInWithoutOidc(client),
	};
}

function sendOidcStatus(client: Client) {
	if (oidcEnabled()) {
		client.emit("oidc:status", oidcStatus(client));
	}
}

// Settings → Account: link the account to the provider, or unlink it. OIDC
// can be turned on by a config reload, so these are always bound.
function bindOidcAccountEvents(socket: Socket, client: Client) {
	socket.on("oidc:status", () => {
		if (oidcEnabled()) {
			socket.emit("oidc:status", oidcStatus(client));
		}
	});

	// Linking adds a way in, so it asks for the same proof as adding a passkey
	socket.on("oidc:link", (data) => {
		if (!oidcEnabled()) {
			socket.emit("oidc:link", {error: "unavailable"});
			return;
		}

		if (client.config.oidcSubject) {
			socket.emit("oidc:link", {error: "linked"});
			return;
		}

		const rp = passkeysEnabled() ? getRelyingParty(socket) : null;

		confirmIdentity(socket, client, data, rp, (reply) => socket.emit("oidc:link", reply))
			.then((ok) => {
				if (ok) {
					const ticket = oidcState.issueLinkTicket(client.name);
					socket.emit("oidc:link", {url: `auth/oidc/start?link=${ticket}`});
				}
			})
			.catch((err: unknown) => {
				log.error(`OIDC: could not start linking for ${client.name}: ${String(err)}`);
				socket.emit("oidc:link", {error: "unavailable"});
			});
	});

	// Back from the provider: the code says which provider account it was
	socket.on("oidc:link:finish", (data) => {
		const subject = oidcEnabled()
			? oidcState.redeemLinkCode(_.isPlainObject(data) ? data.code : undefined, client.name)
			: null;

		if (!subject) {
			log.warn(`OIDC: ${colors.bold(client.name)} sent an invalid or expired link code`);
			socket.emit("oidc:link:finish", {result: "expired"});
			return;
		}

		socket.emit("oidc:link:finish", {result: linkSubject(client, subject)});
	});

	socket.on("oidc:unlink", () => {
		if (!client.config.oidcSubject) {
			sendOidcStatus(client);
			return;
		}

		if (!canSignInWithoutOidc(client)) {
			socket.emit("oidc:unlink", {error: "last"});
			return;
		}

		delete client.config.oidcSubject;
		manager!.saveUser(client);
		log.info(`OIDC: ${colors.bold(client.name)} unlinked`);
		sendOidcStatus(client);
	});
}

function bindPasskeyAccountEvents(socket: Socket, client: Client) {
	const sendList = () =>
		socket.emit("passkey:list", {
			passkeys: passkeys.listPasskeys(client),
			confirm: confirmMode(client),
		});
	const challengeKey = "account:" + socket.id;

	socket.on("disconnect", () => passkeyChallenges.delete(challengeKey));

	socket.on("passkey:list", sendList);

	const confirm = (data: unknown, rp: passkeys.RelyingParty) =>
		confirmIdentity(socket, client, data, rp, (reply) =>
			socket.emit("passkey:register:options", reply)
		);

	socket.on("passkey:register:options", (data) => {
		const rp = getRelyingParty(socket);

		if (!rp) {
			socket.emit("passkey:register:options", {error: "unavailable"});
			return;
		}

		confirm(data, rp)
			.then(async (ok) => {
				if (!ok) {
					return;
				}

				const options = await passkeys.registrationOptions(client, rp);
				passkeyChallenges.set(challengeKey, "register", options.challenge);
				socket.emit("passkey:register:options", {options});
			})
			.catch((err: unknown) => {
				log.error(`Failed to create passkey options: ${String(err)}`);
				socket.emit("passkey:register:options", {error: "unavailable"});
			});
	});

	socket.on("passkey:register", (data) => {
		const challenge = passkeyChallenges.take(challengeKey, "register");
		const rp = getRelyingParty(socket);

		if (
			!_.isPlainObject(data) ||
			!challenge ||
			!rp ||
			!passkeys.isRegistrationResponse(data.response)
		) {
			socket.emit("passkey:register", {success: false, error: "invalid"});
			return;
		}

		const token = client.attachedClients[socket.id]?.token;
		const fallback = (token && client.config.sessions[token]?.agent) || "Passkey";
		const name = passkeys.cleanName(data.name, fallback);

		passkeys
			.verifyRegistration(client, data.response, challenge, rp, name)
			.then((stored) => {
				if (!stored) {
					socket.emit("passkey:register", {success: false, error: "invalid"});
					return;
				}

				manager!.saveUser(client);
				log.info(`User ${colors.bold(client.name)} added passkey "${stored.name}"`);
				socket.emit("passkey:register", {success: true});
				sendList();
			})
			.catch((err: unknown) => {
				log.warn(`Passkey registration for ${client.name} rejected: ${String(err)}`);
				socket.emit("passkey:register", {success: false, error: "invalid"});
			});
	});

	// Asks for the same proof as adding one: a stolen session mustn't be able
	// to strip the passkeys that `passkeys.require` relies on
	socket.on("passkey:remove", (data) => {
		if (!_.isPlainObject(data) || typeof data.id !== "string") {
			return;
		}

		// Already removed, from another tab or device
		if (!(client.config.passkeys || []).some((key) => key.id === data.id)) {
			socket.emit("passkey:remove", {removed: true});
			sendList();
			return;
		}

		const isLast = () => {
			const left = client.config.passkeys || [];
			return left.length === 1 && left[0].id === data.id && !hasOtherSignIn(client);
		};

		const refuseLast = () => {
			socket.emit("passkey:remove", {error: "last"});
			sendList();
		};

		if (isLast()) {
			return refuseLast();
		}

		confirmIdentity(socket, client, data, getRelyingParty(socket), (reply) =>
			socket.emit("passkey:remove", reply)
		)
			.then((ok) => {
				if (!ok) {
					return;
				}

				// Another tab may have removed one while this was being confirmed
				if (isLast()) {
					return refuseLast();
				}

				if (passkeys.removePasskey(client, data.id)) {
					manager!.saveUser(client);
					log.info(`User ${colors.bold(client.name)} removed a passkey`);
				}

				socket.emit("passkey:remove", {removed: true});
				sendList();
			})
			.catch((err: unknown) => {
				log.error(`Could not remove a passkey for ${client.name}: ${String(err)}`);
				socket.emit("passkey:remove", {error: "unavailable"});
			});
	});
}

function requestIsSecure(req: Request) {
	return (
		req.secure || (Config.values.reverseProxy && req.headers["x-forwarded-proto"] === "https")
	);
}

function readCookie(req: {headers: {cookie?: string}}, name: string) {
	for (const part of (req.headers.cookie || "").split(";")) {
		const [key, ...value] = part.trim().split("=");

		if (key === name) {
			return value.join("=");
		}
	}

	return undefined;
}

// Errors go back to the sign-in page in the URL fragment, which never
// reaches the server or proxy logs
function oidcFail(res: Response, reason: string) {
	res.redirect(302, `../../#oidc-error=${encodeURIComponent(reason)}`);
}

// The end of linking from Settings, shown there
function oidcLinkDone(res: Response, result: string) {
	res.redirect(302, `../../#oidc-link=${encodeURIComponent(result)}`);
}

function findBySubject(subject: string) {
	return manager?.clients.find((c) => c.config.oidcSubject === subject);
}

async function oidcStart(req: Request, res: Response) {
	if (!oidcEnabled()) {
		return res.status(404).send("Not found");
	}

	const config = Config.values.oidc;
	const redirectUri = oidc.redirectUriFor(
		config,
		requestOrigin(req.headers, requestIsSecure(req), Config.values.reverseProxy)
	);

	// From Settings: the signed-in user linking their account
	const linking = req.query.link !== undefined;
	const link = linking ? oidcState.redeemLinkTicket(req.query.link) : null;

	if (linking && !link) {
		return oidcLinkDone(res, "expired");
	}

	if (!redirectUri) {
		return linking ? oidcLinkDone(res, "unavailable") : oidcFail(res, "unavailable");
	}

	try {
		const start = await oidcState.begin(redirectUri, link ?? undefined);
		const url = await oidc.authorizationUrl(config, start);
		const secure = new URL(redirectUri).protocol === "https:" ? "; Secure" : "";
		res.setHeader(
			"Set-Cookie",
			`${OIDC_COOKIE}=${start.browser}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secure}`
		);
		res.setHeader("Cache-Control", "no-store");
		res.redirect(302, url.href);
	} catch (err: unknown) {
		log.error(`OIDC: could not reach ${config.issuer}: ${oidc.describeError(err)}`);
		return linking ? oidcLinkDone(res, "unavailable") : oidcFail(res, "unavailable");
	}
}

async function oidcCallback(req: Request, res: Response) {
	if (!oidcEnabled() || !manager) {
		return res.status(404).send("Not found");
	}

	res.setHeader("Cache-Control", "no-store");
	res.setHeader("Set-Cookie", `${OIDC_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);

	const config = Config.values.oidc;
	const ip = Helper.clientIp(
		req.socket.remoteAddress,
		req.headers["x-forwarded-for"],
		Config.values.reverseProxy
	);
	const params = new URLSearchParams(req.originalUrl.split("?")[1] || "");
	const state = params.get("state");
	const pending = oidcState.finish(state, readCookie(req, OIDC_COOKIE));

	if (!state || !pending) {
		log.warn(`OIDC: callback from ${ip} with an unknown or expired state`);
		return oidcFail(res, "expired");
	}

	const fail = (reason: string) =>
		pending.link ? oidcLinkDone(res, reason) : oidcFail(res, reason);

	if (params.has("error")) {
		log.warn(`OIDC: provider returned ${params.get("error")} for ${ip}`);
		return fail("denied");
	}

	let claims: oidc.Claims;

	try {
		// The redirect URI as the provider saw it, not as the proxy forwarded it
		const currentUrl = new URL(pending.redirectUri);
		currentUrl.search = params.toString();
		claims = await oidc.callbackClaims(config, currentUrl, state, pending);
	} catch (err: unknown) {
		log.warn(`OIDC: sign-in from ${ip} rejected: ${oidc.describeError(err)}`);
		return fail("failed");
	}

	const subject = oidc.subjectKey(claims);

	if (!oidc.inAllowedGroup(config, claims)) {
		log.warn(`OIDC: ${String(claims.sub)} from ${ip} refused (not in an allowed group)`);
		return fail("group");
	}

	// Linking happens once the signed-in Settings page sends this back
	if (pending.link) {
		const code = oidcState.issueLinkCode(pending.link, subject);
		return res.redirect(302, `../../#oidc-link-code=${code}`);
	}

	const signIn = (user: string) => {
		const {code, browser} = oidcState.issueCode(user);
		const secure = new URL(pending.redirectUri).protocol === "https:" ? "; Secure" : "";
		res.setHeader("Set-Cookie", [
			`${OIDC_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
			`${OIDC_CODE_COOKIE}=${browser}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secure}`,
		]);
		res.redirect(302, `../../#oidc=${code}`);
	};

	// An account linked to this provider account, whatever its username
	const linked = findBySubject(subject);

	if (linked) {
		return signIn(linked.name);
	}

	const mapped = oidc.mapClaims(config, claims);

	if (!mapped.ok) {
		log.warn(
			`OIDC: ${String(claims.sub)} from ${ip} refused (${
				mapped.reason === "group" ? "not in an allowed group" : "no usable username"
			})`
		);
		return oidcFail(res, mapped.reason);
	}

	let client = findOrLoadUser(mapped.name);
	let created = false;

	if (!client && config.createUsers) {
		if (manager.addUser(mapped.name, null)) {
			log.info(`OIDC: created user ${colors.bold(mapped.name)}`);
			client = manager.loadUser(mapped.name);
			created = true;
		}
	}

	if (!client) {
		log.warn(`OIDC: ${colors.bold(mapped.name)} has no account here`);
		return oidcFail(res, "unknown");
	}

	if (!oidc.mayLink(config, client.config.oidcSubject, subject, created)) {
		log.warn(
			client.config.oidcSubject
				? `OIDC: ${colors.bold(client.name)} is linked to another provider account, refused ${subject}`
				: `OIDC: ${colors.bold(client.name)} exists but isn't linked to ${subject}, refused (see oidc.linkExisting)`
		);
		return oidcFail(res, "unknown");
	}

	if (!client.config.oidcSubject) {
		client.config.oidcSubject = subject;
		manager.saveUser(client);
	}

	signIn(client.name);
}

function linkSubject(client: Client, subject: string) {
	const other = findBySubject(subject);

	if (other && other !== client) {
		log.warn(
			`OIDC: ${colors.bold(client.name)} can't link ${subject}, it's linked to ${colors.bold(other.name)}`
		);
		return "taken";
	}

	if (client.config.oidcSubject && client.config.oidcSubject !== subject) {
		return "linked";
	}

	client.config.oidcSubject = subject;
	manager!.saveUser(client);
	log.info(`OIDC: ${colors.bold(client.name)} linked to ${subject}`);
	sendOidcStatus(client);
	return "ok";
}

function findOrLoadUser(name: string) {
	const loaded = manager!.findClient(name);

	if (loaded) {
		return loaded;
	}

	// LDAP may leave users unloaded until they first sign in
	if (fs.existsSync(Config.getUserConfigPath(name))) {
		return manager!.loadUser(name);
	}

	return undefined;
}

// The browser trades the one-time code from the callback for a session
function oidcAuthentication(socket: Socket, code: unknown): Client | null {
	const clientIp = getClientIp(socket);
	const throttleIp = ipKey(clientIp);
	const throttle = getLoginThrottle();
	const retryAfter = throttle.retryAfter([throttleIp]);

	if (retryAfter > 0) {
		socket.emit("auth:failed", {retryAfter});
		return null;
	}

	// The code only works in the browser it was sent to
	const browser = readCookie(socket.handshake, OIDC_CODE_COOKIE);
	const name = oidcEnabled() ? oidcState.redeemCode(code, browser) : null;
	const client = name ? manager?.findClient(name) : undefined;

	if (!client) {
		throttle.attempt([throttleIp]);
		log.warn(`OIDC: invalid or expired sign-in code from ${colors.bold(clientIp)}`);
		socket.emit("auth:failed");
		return null;
	}

	log.info(`User ${colors.bold(client.name)} signed in with OIDC from ${clientIp}`);
	return client;
}
