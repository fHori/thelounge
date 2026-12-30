import crypto from "crypto";
import IrcFramework, {Client as IRCClient} from "irc-framework";
import {
	BouncerAddNetworkData,
	BouncerAuthMethod,
	BouncerChangeNetworkData,
	BouncerDiscoveredNetwork,
	BouncerStatus,
	BouncerSyncMode,
	BouncerTestNetwork,
	BouncerTestResult,
	BouncerTestStep,
	SharedBouncer,
} from "../../shared/types/bouncer.js";
import type Client from "../client.js";
import Config from "../config.js";
import {containIrcErrors} from "../plugins/ircErrors.js";
import log from "../log.js";
import Msg from "./msg.js";
import {MessageType} from "../../shared/types/msg.js";
import {
	BOUNCER_NETWORKS_CAP,
	BOUNCER_NETWORKS_NOTIFY_CAP,
	buildBouncerAuthOptions,
	isBouncerNetworkDeleted,
	parseBouncerAttrs,
	serializeBouncerAttrs,
} from "../plugins/bouncerAttrs.js";
import type {NetworkFormData, NetworkWithIrcFramework} from "./network.js";

export type BouncerConfig = {
	uuid: string;
	name: string;
	host: string;
	port: number;
	tls: boolean;
	rejectUnauthorized: boolean;
	username: string;
	password: string;
	authMethod: BouncerAuthMethod;
	clientId: string;
	syncMode?: BouncerSyncMode;
	enabledNetIds?: string[];
	disabledNetIds?: string[];
	removedNetworks?: Record<string, RemovedNetwork>;
};

/** What adding a removed network back restores: its history and its place */
type RemovedNetwork = {uuid: string; position: number};

type BatchCommand = {
	command?: string;
	params?: string[];
	batch?: {id?: string; type?: string};
};

type BatchEndEvent = {
	id: string;
	type: string;
	commands?: BatchCommand[];
};

type PendingChange = {
	netId: string;
	attrs: Record<string, string>;
	timer: ReturnType<typeof setTimeout>;
	// Tells the browser no answer will come
	onLost: () => void;
};

const CHANGE_REPLY_TIMEOUT_MS = 20_000;

const ATTR_LABELS: Record<string, string> = {
	name: "name",
	host: "server",
	port: "port",
	tls: "TLS setting",
	nickname: "nick",
	username: "username",
	realname: "real name",
	pass: "password",
};

/** Turns a `FAIL BOUNCER <code> CHANGENETWORK ...` reply into a sentence */
export function describeChangeNetworkFailure(
	bouncerName: string,
	code: string | undefined,
	context: string[],
	description: string | undefined
): string {
	// soju puts the attribute last, with or without the netid before it
	const attr = context.length > 1 ? context[context.length - 1] : "";
	const label = ATTR_LABELS[attr] ?? (attr ? `${attr} setting` : "setting");

	switch (code) {
		case "INVALID_NETID":
			return `${bouncerName} no longer has this network.`;
		case "INVALID_ATTRIBUTE":
			return `${bouncerName} rejected the ${label}.`;
		case "READ_ONLY_ATTRIBUTE":
		case "UNKNOWN_ATTRIBUTE":
			return `${bouncerName} can't change the ${label}.`;
	}

	const text = (description || "").replace(/^failed to update network:\s*/i, "").trim();

	return text
		? `${bouncerName}: ${text.charAt(0).toUpperCase()}${text.slice(1)}`
		: `${bouncerName} couldn't change the network.`;
}

const MAX_RECONNECT_WAIT_MS = 300_000;
const BASE_RECONNECT_WAIT_MS = 2_000;
// A rejected login is usually a config problem, but soju also rejects logins
// briefly while it starts, so keep trying, just slowly.
const AUTH_RETRY_MIN_WAIT_MS = 60_000;

function removedMap(entries: unknown): Map<string, RemovedNetwork> {
	const map = new Map<string, RemovedNetwork>();

	if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
		return map;
	}

	for (const [netId, entry] of Object.entries(entries as Record<string, unknown>)) {
		const {uuid, position} = (entry ?? {}) as Partial<RemovedNetwork>;

		if (netId && typeof uuid === "string" && uuid.length > 0) {
			map.set(netId, {
				uuid: uuid.substring(0, 100),
				// -1: no known place, it goes at the end
				position: Number.isInteger(position) ? Math.max(-1, position!) : -1,
			});
		}
	}

	return map;
}

function idSet(ids: unknown): Set<string> {
	return new Set(
		Array.isArray(ids)
			? ids.filter((id): id is string => typeof id === "string" && id.length > 0)
			: []
	);
}

/**
 * Pulls the network part out of a soju/ZNC login such as `user/net@client`,
 * `user@client/net` or `user/net`, along with the bare account name.
 */
export function parseBouncerLogin(login: string): {user: string; network: string} {
	const slash = login.indexOf("/");
	const before = slash === -1 ? login : login.slice(0, slash);
	const after = slash === -1 ? "" : login.slice(slash + 1);

	return {
		user: before.split("@")[0].trim().toLowerCase(),
		network: after.split("@")[0].trim().toLowerCase(),
	};
}

/** The bouncer's `host` attribute for a network, as a bare lowercase hostname */
export function upstreamHostFromAttrs(attrs: Record<string, string>): string | undefined {
	return (attrs.host ?? "").trim().toLowerCase() || undefined;
}

function cleanString(value: unknown, maxLen = 300): string {
	return typeof value === "string"
		? value
				.replace(/[\x00\r\n]/g, "")
				.trim()
				.substring(0, maxLen)
		: "";
}

// How long a test waits after QUIT before dropping the socket
export const TEST_QUIT_GRACE_MS = 1500;

// Ends a test connection for good. irc-framework only half-closes a connected
// socket and stops its ping timeout, so a host that never answers would keep
// it open; the socket is destroyed right away, or shortly after QUIT
function hangUp(irc: IRCClient, registered: boolean): void {
	const destroy = () => {
		irc.removeAllListeners();
		irc.connection?.end();
		irc.connection?.transport?.disposeSocket?.();
	};

	if (registered) {
		irc.quit("");
		setTimeout(destroy, TEST_QUIT_GRACE_MS).unref?.();
	} else {
		destroy();
	}
}

function describeSocketError(err: Error & {code?: string}, target: string): string {
	switch (err.code) {
		case "ENOTFOUND":
		case "EAI_AGAIN":
			return `Can't find ${target.replace(/:\d+$/, "")}.`;
		case "ECONNREFUSED":
			return `${target} refused the connection.`;
		case "ETIMEDOUT":
		case "EHOSTUNREACH":
		case "ENETUNREACH":
			return `Can't reach ${target}.`;
		case "DEPTH_ZERO_SELF_SIGNED_CERT":
		case "SELF_SIGNED_CERT_IN_CHAIN":
		case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
		case "CERT_HAS_EXPIRED":
		case "ERR_TLS_CERT_ALTNAME_INVALID":
			return `Untrusted certificate: ${err.message}`;
		case "ERR_SSL_WRONG_VERSION_NUMBER":
		case "ERR_SSL_PACKET_LENGTH_TOO_LONG":
			return `${target} doesn't speak TLS. Check the port or turn TLS off.`;
		default:
			return err.message;
	}
}

export class Bouncer {
	uuid: string;
	name: string;
	host: string;
	port: number;
	tls: boolean;
	rejectUnauthorized: boolean;
	username: string;
	password: string;
	authMethod: BouncerAuthMethod;
	clientId: string;
	syncMode: BouncerSyncMode;
	enabledNetIds: Set<string>;
	// Auto mode: networks the user removed, which syncing must not add back
	disabledNetIds: Set<string>;
	// Networks the user removed, by bouncer id: adding one back reuses its
	// uuid, which is what its stored history is filed under, and its place
	removedNetworks: Map<string, RemovedNetwork>;
	discovered = new Map<string, Record<string, string>>();

	status: BouncerStatus = "disconnected";
	error: string | null = null;
	irc: IRCClient | null = null;

	private destroyed = false;
	private unsupported = false;
	private authFailed = false;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private reconnectAttempts = 0;
	private pendingAddMatches: Array<{host: string; name?: string; expiresAt: number}> = [];
	// CHANGENETWORK requests waiting for a reply, oldest first
	private pendingChanges: PendingChange[] = [];

	constructor(attr: Partial<BouncerConfig> = {}) {
		const tls = attr.tls !== undefined ? Boolean(attr.tls) : true;
		const parsedPort =
			typeof attr.port === "number" ? attr.port : parseInt(String(attr.port ?? ""), 10);

		this.uuid = cleanString(attr.uuid, 100) || crypto.randomUUID();
		this.host = cleanString(attr.host, 255).toLowerCase();
		this.tls = tls;
		this.port =
			Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
				? parsedPort
				: tls
					? 6697
					: 6667;
		this.rejectUnauthorized =
			attr.rejectUnauthorized !== undefined ? Boolean(attr.rejectUnauthorized) : true;
		this.username = cleanString(attr.username, 100);
		this.password =
			typeof attr.password === "string"
				? attr.password.replace(/[\x00\r\n]/g, "").substring(0, 300)
				: "";
		this.authMethod = attr.authMethod === "pass" ? "pass" : "sasl";
		this.clientId = cleanString(attr.clientId, 64) || "thelounge";
		this.syncMode = attr.syncMode === "manual" ? "manual" : "auto";
		this.enabledNetIds = idSet(attr.enabledNetIds);
		this.disabledNetIds = idSet(attr.disabledNetIds);
		this.removedNetworks = removedMap(attr.removedNetworks);
		this.name = cleanString(attr.name, 100) || this.host;
	}

	// Same host, port and TLS, so the saved password may be sent there
	// Also false when certificate checks were turned off: the saved password
	// would then go to whoever answers on that address
	sameAddress(other: {
		host: string;
		port: number;
		tls: boolean;
		rejectUnauthorized: boolean;
	}): boolean {
		return (
			this.host === other.host.toLowerCase() &&
			this.port === other.port &&
			this.tls === other.tls &&
			(other.rejectUnauthorized || !this.rejectUnauthorized)
		);
	}

	validate(): string | null {
		this.host = cleanString(this.host, 255).toLowerCase();
		this.name = cleanString(this.name, 100);
		this.username = cleanString(this.username, 100);
		this.password =
			typeof this.password === "string"
				? this.password.replace(/[\x00\r\n]/g, "").substring(0, 300)
				: "";
		this.clientId = cleanString(this.clientId, 64) || "thelounge";
		this.authMethod = this.authMethod === "pass" ? "pass" : "sasl";

		if (!Number.isInteger(this.port) || this.port < 1 || this.port > 65535) {
			return "Port must be between 1 and 65535.";
		}

		if (Config.values.lockNetwork) {
			if (
				!Config.values.public &&
				this.host.length > 0 &&
				this.host !== Config.values.defaults.host
			) {
				return `The hostname you specified (${this.host}) is not allowed.`;
			}

			this.host = Config.values.defaults.host;
			this.port = Config.values.defaults.port;
			this.tls = Config.values.defaults.tls;
			this.rejectUnauthorized = Config.values.defaults.rejectUnauthorized;
		}

		if (!this.host) {
			return "You must specify a bouncer hostname.";
		}

		if (!this.username) {
			return "You must specify a bouncer username.";
		}

		if (!this.password) {
			return "You must specify a bouncer password.";
		}

		if (!this.name) {
			this.name = this.host;
		}

		return null;
	}

	connect(client: Client, ircFactory?: () => IRCClient): void {
		this.clearReconnectTimer();
		this.teardownIrc();

		this.destroyed = false;
		this.unsupported = false;
		this.authFailed = false;
		this.status = "connecting";

		const irc = this.createIrc(ircFactory);
		this.irc = irc;

		irc.requestCap([BOUNCER_NETWORKS_CAP, BOUNCER_NETWORKS_NOTIFY_CAP]);

		this.bindControlEvents(irc, client);
		client.emitBouncers();
		irc.connect();
	}

	private createIrc(ircFactory?: () => IRCClient): IRCClient {
		const irc = ircFactory
			? ircFactory()
			: new IrcFramework.Client({
					version: false,
					outgoing_addr: Config.values.bind,
					auto_reconnect: false,
				});

		containIrcErrors(irc, `bouncer ${this.name}`);

		const authOptions = buildBouncerAuthOptions({
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
		});

		const options = ((irc as unknown as {options?: Record<string, unknown>}).options ??= {});
		options.host = this.host;
		options.port = this.port;
		options.tls = this.tls;
		options.rejectUnauthorized = this.rejectUnauthorized;
		options.nick = this.username;
		options.gecos = this.username;
		options.username = authOptions.username;
		options.password = authOptions.password;
		options.account =
			authOptions.sasl === "plain"
				? {
						account: authOptions.saslAccount,
						password: authOptions.saslPassword,
					}
				: {};

		return irc;
	}

	// One-off sign-in with these settings, separate from the live connection.
	// onProgress gets the steps as each one starts and ends
	test(
		ircFactory?: () => IRCClient,
		timeoutMs = 15000,
		onProgress?: (progress: BouncerTestResult) => void,
		signal?: AbortSignal
	): Promise<BouncerTestResult> {
		const irc = this.createIrc(ircFactory);
		const target = `${this.host}:${this.port}`;
		const startedAt = Date.now();
		const steps: BouncerTestStep[] = [
			{id: "connect", status: "running"},
			{id: "signin", status: "pending"},
			{id: "networks", status: "pending"},
		];
		let socketError: (Error & {code?: string}) | null = null;
		let serverError = "";
		let registered = false;

		const snapshot = (done: boolean, extra: Partial<BouncerTestResult> = {}) => ({
			done,
			ok: false,
			message: "",
			steps: steps.map((step) => ({...step})),
			...extra,
		});

		// Ends the running step and starts the next one
		const advance = (detail?: string) => {
			const i = steps.findIndex((step) => step.status === "running");

			if (i < 0) {
				return;
			}

			steps[i] = {...steps[i], status: "ok", detail};

			if (steps[i + 1]) {
				steps[i + 1].status = "running";
			}

			onProgress?.(snapshot(false));
		};

		return new Promise((resolve) => {
			let done = false;
			// eslint-disable-next-line prefer-const -- set once finish exists
			let timer: ReturnType<typeof setTimeout> | undefined;
			// eslint-disable-next-line prefer-const -- set once finish exists
			let onAbort: () => void;

			const finish = (
				outcome:
					| {ok: true; networks: BouncerTestNetwork[]}
					| {ok: false; message: string; detail?: string}
			) => {
				if (done) {
					return;
				}

				done = true;
				clearTimeout(timer);

				let message: string;

				if (outcome.ok) {
					const count = outcome.networks.length;
					message = `Signed in. ${count} ${count === 1 ? "network" : "networks"}.`;
					advance(`${count} ${count === 1 ? "network" : "networks"}`);
				} else {
					message = outcome.message;

					for (const step of steps) {
						if (step.status === "running") {
							step.status = "fail";
							step.detail = outcome.detail ?? message;
						} else if (step.status === "pending") {
							step.status = "skipped";
						}
					}
				}

				signal?.removeEventListener("abort", onAbort);
				hangUp(irc, registered);

				const result = snapshot(true, {
					ok: outcome.ok,
					message,
					ms: Date.now() - startedAt,
					...(outcome.ok ? {networks: outcome.networks} : {}),
				});
				onProgress?.(result);
				resolve(result);
			};

			timer = setTimeout(() => {
				const seconds = Math.round(timeoutMs / 1000);
				finish({
					ok: false,
					message: registered
						? `The bouncer didn't list its networks within ${seconds} s.`
						: `No answer from ${target} within ${seconds} s.`,
				});
			}, timeoutMs);

			irc.on("socket connected", () => {
				advance(this.tls ? "Connected with TLS" : "Connected without TLS");
			});

			irc.on("sasl failed", (event: {reason?: string; message?: string}) => {
				const reason = event?.message?.replace(/^SASL authentication failed:?\s*/i, "");

				finish({
					ok: false,
					message: reason
						? `SASL sign-in failed: ${reason}`
						: event?.reason === "capability_missing"
							? "The server does not offer SASL. Try PASS."
							: "SASL sign-in failed.",
					detail: reason
						? `${reason} (SASL)`
						: event?.reason === "capability_missing"
							? "The server does not offer SASL. Try PASS."
							: "Rejected (SASL)",
				});
			});

			irc.on("irc error", (event: {error?: string; reason?: string}) => {
				if (event?.error === "password_mismatch" || event?.error === "passwdmismatch") {
					finish({ok: false, message: event.reason || "Wrong username or password."});
				} else if (event?.error === "irc" && event.reason) {
					serverError = event.reason;
				}
			});

			// A plain IRC server where the nick is taken would stall sign-in
			irc.on("nick in use", () => {
				if (!registered) {
					irc.changeNick(`${this.username.substring(0, 20)}_${crypto.randomInt(1000)}`);
				}
			});

			irc.on("registered", () => {
				registered = true;
				advance(`${this.username} with ${this.authMethod === "pass" ? "PASS" : "SASL"}`);

				if (!irc.network.cap.isEnabled(BOUNCER_NETWORKS_CAP)) {
					finish({
						ok: false,
						message: `Not a bouncer this can sync: no ${BOUNCER_NETWORKS_CAP}.`,
					});
					return;
				}

				irc.raw("BOUNCER", "LISTNETWORKS");
			});

			irc.on(`batch end ${BOUNCER_NETWORKS_CAP}`, (batch: BatchEndEvent) => {
				const networks: BouncerTestNetwork[] = [];

				for (const cmd of batch.commands ?? []) {
					if (
						cmd.command !== "BOUNCER" ||
						String(cmd.params?.[0] ?? "").toUpperCase() !== "NETWORK" ||
						isBouncerNetworkDeleted(cmd.params?.[2])
					) {
						continue;
					}

					const attrs = parseBouncerAttrs(cmd.params?.[2] ?? "");
					networks.push({
						name: attrs.name || attrs.host || String(cmd.params?.[1] ?? ""),
						host: attrs.host || undefined,
						state: attrs.state || undefined,
					});
				}

				networks.sort((x, y) => x.name.toLowerCase().localeCompare(y.name.toLowerCase()));
				finish({ok: true, networks});
			});

			// irc-framework hands the socket's error to "socket close"
			irc.on("socket close", (err?: unknown) => {
				if (err instanceof Error) {
					socketError = err;
				}

				finish({
					ok: false,
					message: socketError
						? describeSocketError(socketError, target)
						: serverError
							? `Disconnected: ${serverError}`
							: `${target} closed the connection before sign-in.`,
				});
			});

			onAbort = () => finish({ok: false, message: "Test cancelled."});

			if (signal?.aborted) {
				onAbort();
				return;
			}

			signal?.addEventListener("abort", onAbort);
			onProgress?.(snapshot(false));
			irc.requestCap([BOUNCER_NETWORKS_CAP]);
			irc.connect();
		});
	}

	private bindControlEvents(irc: IRCClient, client: Client): void {
		irc.on("connecting", () => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			this.status = "connecting";
			client.emitBouncers();
		});

		irc.on("sasl failed", (event: {reason?: string; message?: string}) => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			this.authFailed = true;
			this.status = "error";
			this.error = event?.message
				? `SASL authentication failed: ${event.message}`
				: "SASL authentication failed. Check credentials or switch to PASS auth.";
			client.emitBouncers();
			irc.connection?.end();
		});

		irc.on("irc error", (event: {error?: string; reason?: string}) => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			if (event?.error === "password_mismatch" || event?.error === "passwdmismatch") {
				this.authFailed = true;
				this.status = "error";
				this.error = event.reason || "Authentication failed: invalid credentials.";
				client.emitBouncers();
				irc.connection?.end();
			}
		});

		irc.on(
			"standard reply",
			(reply: {
				type?: string;
				command?: string;
				code?: string;
				context?: string[];
				description?: string;
			}) => {
				if (this.destroyed || this.irc !== irc) {
					return;
				}

				if (reply?.type !== "FAIL" || reply?.command?.toUpperCase() !== "BOUNCER") {
					return;
				}

				const context = Array.isArray(reply.context) ? reply.context.map(String) : [];

				if (context[0]?.toUpperCase() === "CHANGENETWORK") {
					// FAIL BOUNCER <code> CHANGENETWORK <netid> names the network,
					// though some replies put an attribute there or leave it out.
					// Those come in the order the requests went out.
					const netId = this.discovered.has(context[1]) ? context[1] : undefined;
					const idx = netId ? this.pendingChanges.findIndex((p) => p.netId === netId) : 0;

					// Its change already timed out, and the user was told
					if (idx === -1) {
						return;
					}

					const [pending] = this.pendingChanges.splice(idx, 1);

					if (pending) {
						clearTimeout(pending.timer);
					}

					client.emit("bouncer:error", {
						uuid: this.uuid,
						netId: pending?.netId,
						message: describeChangeNetworkFailure(
							this.name,
							reply.code,
							context,
							reply.description
						),
					});
					return;
				}

				client.emit("bouncer:error", {
					uuid: this.uuid,
					message: reply.description || reply.code || "Bouncer command failed.",
				});
			}
		);

		irc.on("registered", () => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			if (!irc.network.cap.isEnabled(BOUNCER_NETWORKS_CAP)) {
				this.unsupported = true;
				this.status = "error";
				this.error = `Server does not advertise ${BOUNCER_NETWORKS_CAP}.`;
				log.warn(
					`Bouncer "${this.name}" (${this.host}:${this.port}) does not support ${BOUNCER_NETWORKS_CAP}`
				);
				client.emitBouncers();
				irc.connection?.end();
				return;
			}

			this.reconnectAttempts = 0;
			this.status = "connected";
			this.error = null;
			client.emitBouncers();
			irc.raw("BOUNCER", "LISTNETWORKS");
		});

		irc.on(`batch end ${BOUNCER_NETWORKS_CAP}`, (batch: BatchEndEvent) => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			const snapshot = new Map<string, Record<string, string>>();

			for (const cmd of batch.commands ?? []) {
				if (
					cmd.command !== "BOUNCER" ||
					String(cmd.params?.[0] ?? "").toUpperCase() !== "NETWORK" ||
					!cmd.params ||
					cmd.params.length < 2
				) {
					continue;
				}

				const netId = String(cmd.params[1]);
				const rawPayload = cmd.params[2];

				if (isBouncerNetworkDeleted(rawPayload)) {
					snapshot.delete(netId);
					continue;
				}

				snapshot.set(netId, parseBouncerAttrs(rawPayload ?? ""));
			}

			this.reconcileSnapshot(client, snapshot);
		});

		irc.on("unknown command", (cmd: BatchCommand) => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			if (cmd.batch?.type === BOUNCER_NETWORKS_CAP) {
				return;
			}

			if (cmd.command !== "BOUNCER" || !cmd.params || cmd.params.length < 2) {
				return;
			}

			const subcommand = String(cmd.params[0] ?? "").toUpperCase();

			if (subcommand === "ADDNETWORK") {
				const netId = String(cmd.params[1]);

				if (this.syncMode === "manual") {
					const newlyEnabled = !this.enabledNetIds.has(netId);
					this.enabledNetIds.add(netId);

					if (this.discovered.has(netId)) {
						const exists = client.networks.some(
							(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
						);

						if (!exists) {
							this.attachDiscoveredNetwork(client, netId);
							return;
						}
					}

					if (newlyEnabled) {
						client.save();
						client.emitBouncers();
					}
				}

				return;
			}

			if (subcommand === "CHANGENETWORK") {
				this.handleChangeConfirmed(client, String(cmd.params[1]));
				return;
			}

			if (subcommand !== "NETWORK") {
				return;
			}

			const netId = String(cmd.params[1]);
			const rawPayload = cmd.params[2];

			if (isBouncerNetworkDeleted(rawPayload)) {
				this.handleNetworkDeleted(client, netId);
			} else {
				this.handleNetworkUpsert(client, netId, parseBouncerAttrs(rawPayload ?? ""));
			}
		});

		irc.on("socket error", (err: unknown) => {
			if (this.destroyed || this.irc !== irc || this.authFailed || this.unsupported) {
				return;
			}

			this.error = err instanceof Error ? err.message : String(err);
			client.emitBouncers();
		});

		irc.on("socket close", () => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			if (this.unsupported) {
				return;
			}

			if (!this.authFailed) {
				this.status = "disconnected";
				client.emitBouncers();
			}

			this.scheduleReconnect(client);
		});
	}

	private scheduleReconnect(client: Client): void {
		if (this.destroyed || this.unsupported || this.reconnectTimer) {
			return;
		}

		const attempt = this.reconnectAttempts;
		this.reconnectAttempts++;
		const backoff = Math.min(
			MAX_RECONNECT_WAIT_MS,
			Math.max(
				BASE_RECONNECT_WAIT_MS * Math.pow(2, attempt),
				this.authFailed ? AUTH_RETRY_MIN_WAIT_MS : 0
			)
		);
		const jitter = Math.floor(Math.random() * 2000);
		const delay = backoff + jitter;

		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;

			if (!this.destroyed && !this.unsupported) {
				this.connect(client);
			}
		}, delay);
	}

	private clearReconnectTimer(): void {
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private teardownIrc(): void {
		this.clearPendingChanges();

		if (this.irc) {
			const oldIrc = this.irc;
			this.irc = null;
			oldIrc.removeAllListeners();
			oldIrc.connection?.end();
		}
	}

	private syncExistingName(
		client: Client,
		existing: Client["networks"][number],
		attrs: Record<string, string>
	): void {
		if (!Object.prototype.hasOwnProperty.call(attrs, "name")) {
			return;
		}

		const nextName = attrs.name || attrs.host || existing.name;

		if (nextName && existing.name !== nextName) {
			existing.name = nextName;
			existing.getLobby().name = nextName;
			client.emit("network:name", {
				uuid: existing.uuid,
				name: existing.name,
			});
			client.save();
		}
	}

	/**
	 * Keeps the network's upstream IRC host (the bouncer's `host` attribute)
	 * current, so trackers from config.js match through the bouncer.
	 * Returns whether it changed.
	 */
	private syncUpstreamHost(
		client: Client,
		network: Client["networks"][number],
		attrs: Record<string, string>,
		notify = true
	): boolean {
		if (!Object.prototype.hasOwnProperty.call(attrs, "host")) {
			return false;
		}

		const next = upstreamHostFromAttrs(attrs);

		if (network.bouncerUpstreamHost === next) {
			return false;
		}

		network.bouncerUpstreamHost = next;

		if (notify) {
			network.emitTrackerInfo(client);
			client.save();
		}

		return true;
	}

	private findChild(client: Client, netId: string) {
		return client.networks.find((n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId);
	}

	private wantsNetwork(netId: string): boolean {
		return this.syncMode === "auto"
			? !this.disabledNetIds.has(netId)
			: this.enabledNetIds.has(netId);
	}

	/**
	 * Finds a network the user set up by hand for this bouncer account
	 * (`user/<network>@client` and friends) so it can be taken over instead of
	 * duplicated, keeping its UUID, history and settings.
	 */
	private findHandMadeNetwork(client: Client, netId: string, attrs: Record<string, string>) {
		const wanted = new Set(
			[attrs.name, netId].filter(Boolean).map((v) => v.trim().toLowerCase())
		);
		const account = this.username.trim().toLowerCase();

		return client.networks.find((n) => {
			if (n.bouncerUuid || n.host.toLowerCase() !== this.host || n.port !== this.port) {
				return false;
			}

			const logins = [n.saslAccount, n.username, n.password.split(":")[0]];

			return logins.some((login) => {
				if (!login) {
					return false;
				}

				const parsed = parseBouncerLogin(login);
				return parsed.user === account && parsed.network && wanted.has(parsed.network);
			});
		});
	}

	private adoptNetwork(
		client: Client,
		network: Client["networks"][number],
		netId: string,
		attrs: Record<string, string>
	): void {
		const authOptions = buildBouncerAuthOptions({
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
		});

		network.bouncerUuid = this.uuid;
		network.bouncerNetId = netId;
		this.syncUpstreamHost(client, network, attrs, false);
		network.tls = this.tls;
		network.rejectUnauthorized = this.rejectUnauthorized;
		Object.assign(network, authOptions);

		// The running connection stays as it is; the next one logs in with the
		// bouncer's account and binds with BOUNCER BIND.
		if (network.irc) {
			const withIrc = network as NetworkWithIrcFramework;
			withIrc.setIrcFrameworkOptions(client);
			withIrc.enableBouncerBind();
		}

		log.info(`Bouncer "${this.name}" took over network ${network.name} (${network.uuid})`);
		client.emit("network:bouncer-managed", {
			network: network.uuid,
			bouncerUuid: this.uuid,
			bouncerNetId: netId,
		});
		network.emitTrackerInfo(client);
		client.save();
	}

	/** Takes over a matching hand-made network, whatever the sync mode. */
	private adoptHandMade(client: Client, netId: string, attrs: Record<string, string>): boolean {
		const handMade = this.findHandMadeNetwork(client, netId, attrs);

		if (!handMade) {
			return false;
		}

		if (this.syncMode === "manual") {
			this.enabledNetIds.add(netId);
		}

		this.disabledNetIds.delete(netId);
		this.adoptNetwork(client, handMade, netId, attrs);
		return true;
	}

	private connectChildNetwork(
		client: Client,
		netId: string,
		attrs: Record<string, string>
	): void {
		if (this.adoptHandMade(client, netId, attrs)) {
			return;
		}

		const displayName = attrs.name || attrs.host || netId;
		const authOptions = buildBouncerAuthOptions({
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
		});

		// A network the user removed comes back under its old uuid, so its
		// stored history shows again. Unless something else took that uuid.
		const removed = this.removedNetworks.get(netId);
		const uuid =
			removed && !client.networks.some((n) => n.uuid === removed.uuid)
				? removed.uuid
				: undefined;
		this.removedNetworks.delete(netId);

		const formData: NetworkFormData = {
			uuid,
			name: displayName,
			host: this.host,
			port: this.port,
			tls: this.tls,
			rejectUnauthorized: this.rejectUnauthorized,
			nick: attrs.nickname || this.username,
			realname: attrs.realname || attrs.nickname || this.username,
			...authOptions,
			bouncerUuid: this.uuid,
			bouncerNetId: netId,
			bouncerUpstreamHost: upstreamHostFromAttrs(attrs),
		};

		client.connectToNetwork(formData, false);

		// Back in the spot it had in the network list
		if (removed && removed.position >= 0) {
			const added = client.networks.find(
				(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
			);
			const order = client.networks.map((n) => n.uuid).filter((u) => u !== added?.uuid);

			if (added && removed.position < order.length) {
				order.splice(removed.position, 0, added.uuid);
				client.sortNetworks(order);
			}
		}
	}

	private consumePendingAddMatch(attrs: Record<string, string>): boolean {
		const now = Date.now();
		this.pendingAddMatches = this.pendingAddMatches.filter((m) => m.expiresAt > now);
		const attrsHost = (attrs.host ?? "").trim().toLowerCase();
		const attrsName = (attrs.name ?? "").trim().toLowerCase();
		const idx = this.pendingAddMatches.findIndex(
			(m) =>
				(attrsHost && m.host === attrsHost) ||
				(attrsName && m.name && m.name.toLowerCase() === attrsName)
		);

		if (idx === -1) {
			return false;
		}

		this.pendingAddMatches.splice(idx, 1);
		return true;
	}

	/** Called by Client.removeNetwork; `byUser` removals stick across syncs. */
	forgetChild(netId: string, byUser: boolean, removed?: RemovedNetwork): void {
		if (!byUser) {
			return;
		}

		if (removed) {
			this.removedNetworks.set(netId, removed);
		}

		if (this.syncMode === "manual") {
			this.enabledNetIds.delete(netId);
		} else if (this.discovered.has(netId)) {
			this.disabledNetIds.add(netId);
		}
	}

	private orphanNetwork(client: Client, network: Client["networks"][number]): void {
		if (network.bouncerUnlisted) {
			return;
		}

		network.bouncerUnlisted = true;
		network.quit();
		network.getLobby().pushMessage(
			client,
			new Msg({
				type: MessageType.ERROR,
				text: `${this.name} no longer lists this network. Disconnected; /quit removes it.`,
			}),
			true
		);
		client.save();
	}

	private restoreOrphan(client: Client, network: Client["networks"][number]): void {
		if (!network.bouncerUnlisted) {
			return;
		}

		network.bouncerUnlisted = undefined;

		// The user may have connected it meanwhile
		if (network.shouldConnect() && !network.irc?.connected) {
			network.irc?.connect();
		}

		client.save();
	}

	reconcileSnapshot(client: Client, snapshot: Map<string, Record<string, string>>): void {
		this.discovered.clear();

		for (const [netId, attrs] of snapshot.entries()) {
			this.discovered.set(netId, {...attrs});
		}

		let idsChanged = false;

		for (const netId of Array.from(this.enabledNetIds)) {
			if (!snapshot.has(netId) && !this.findChild(client, netId)) {
				this.enabledNetIds.delete(netId);
				idsChanged = true;
			}
		}

		for (const netId of Array.from(this.disabledNetIds)) {
			if (!snapshot.has(netId)) {
				this.disabledNetIds.delete(netId);
				idsChanged = true;
			}
		}

		for (const [netId, attrs] of snapshot.entries()) {
			const existing = this.findChild(client, netId);

			if (existing) {
				this.syncExistingName(client, existing, attrs);
				this.syncUpstreamHost(client, existing, attrs);
				this.restoreOrphan(client, existing);

				if (this.syncMode === "manual" && !this.enabledNetIds.has(netId)) {
					this.enabledNetIds.add(netId);
					idsChanged = true;
				}
			} else if (this.adoptHandMade(client, netId, attrs)) {
				idsChanged = true;
			} else if (this.wantsNetwork(netId)) {
				this.connectChildNetwork(client, netId, attrs);
			}
		}

		// A network missing from the list may be a bouncer hiccup or migration,
		// so keep it (and its settings) disconnected rather than deleting it.
		// Explicit `BOUNCER NETWORK <id> *` deletions still remove it.
		for (const network of client.networks) {
			if (
				network.bouncerUuid === this.uuid &&
				network.bouncerNetId &&
				!snapshot.has(network.bouncerNetId)
			) {
				this.orphanNetwork(client, network);
			}
		}

		if (idsChanged) {
			client.save();
		}

		client.emitBouncers();
	}

	handleNetworkUpsert(client: Client, netId: string, attrs: Record<string, string>): void {
		const merged = {...(this.discovered.get(netId) ?? {}), ...attrs};

		// An attribute without a value has been removed
		for (const [key, value] of Object.entries(attrs)) {
			if (value === "") {
				delete merged[key];
			}
		}

		this.discovered.set(netId, merged);

		const existing = this.findChild(client, netId);

		if (existing) {
			this.syncExistingName(client, existing, attrs);
			this.syncUpstreamHost(client, existing, attrs);
			this.restoreOrphan(client, existing);
			client.emitBouncers();
			return;
		}

		if (this.adoptHandMade(client, netId, merged)) {
			client.emitBouncers();
			return;
		}

		if (this.syncMode === "manual" && !this.enabledNetIds.has(netId)) {
			if (this.consumePendingAddMatch(merged)) {
				this.enabledNetIds.add(netId);
			}
		}

		if (this.wantsNetwork(netId)) {
			this.connectChildNetwork(client, netId, merged);
		}

		client.emitBouncers();
	}

	handleNetworkDeleted(client: Client, netId: string): void {
		this.discovered.delete(netId);
		const hadIds = [this.enabledNetIds, this.disabledNetIds, this.removedNetworks]
			.map((ids) => ids.delete(netId))
			.includes(true);

		const existing = this.findChild(client, netId);

		if (existing) {
			client.removeNetwork(existing, undefined, {internal: true});
		} else if (hadIds) {
			client.save();
		}

		client.emitBouncers();
	}

	attachDiscoveredNetwork(client: Client, netId: string): string | null {
		const attrs = this.discovered.get(netId);

		if (!attrs) {
			return "Network not found on bouncer.";
		}

		if (this.syncMode === "manual") {
			this.enabledNetIds.add(netId);
		}

		this.disabledNetIds.delete(netId);

		const existing = this.findChild(client, netId);

		if (existing) {
			this.syncUpstreamHost(client, existing, attrs);
			this.restoreOrphan(client, existing);
			client.save();
			client.emitBouncers();
			return null;
		}

		this.connectChildNetwork(client, netId, attrs);
		client.emitBouncers();
		return null;
	}

	detachDiscoveredNetwork(client: Client, netId: string): boolean {
		const existing = this.findChild(client, netId);

		if (existing) {
			client.removeNetwork(existing);
		} else {
			this.forgetChild(netId, true);
			client.save();
		}

		client.emitBouncers();
		return true;
	}

	addUpstreamNetwork(data: Omit<BouncerAddNetworkData, "bouncerUuid">): string | null {
		if (this.status !== "connected" || !this.irc?.connected) {
			return "Bouncer is not connected.";
		}

		const host = cleanString(data.host, 255).toLowerCase();

		if (!host) {
			return "You must specify a server hostname.";
		}

		let portStr: string | undefined;

		if (data.port !== undefined && data.port !== "") {
			const parsedPort = parseInt(String(data.port), 10);

			if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
				return "Port must be between 1 and 65535.";
			}

			portStr = String(parsedPort);
		}

		const cleanName = cleanString(data.name, 100) || undefined;
		const attrs = serializeBouncerAttrs({
			name: cleanName,
			host,
			port: portStr,
			tls: data.tls ? "1" : "0",
			nickname: cleanString(data.nick, 100) || undefined,
			username: cleanString(data.username, 100) || undefined,
			realname: cleanString(data.realname, 300) || undefined,
			pass:
				typeof data.password === "string" && data.password.length > 0
					? data.password.replace(/[\x00\r\n]/g, "").substring(0, 300)
					: undefined,
		});

		if (this.syncMode === "manual") {
			this.pendingAddMatches.push({
				host,
				name: cleanName,
				expiresAt: Date.now() + 15_000,
			});
		}

		this.irc.raw("BOUNCER", "ADDNETWORK", attrs);

		return null;
	}

	/**
	 * Sends `BOUNCER CHANGENETWORK` with the attributes that differ from what
	 * the bouncer last listed. The network keeps its uuid, history and place;
	 * the bouncer's `BOUNCER NETWORK` update renames it here.
	 */
	changeUpstreamNetwork(
		client: Client,
		data: Omit<BouncerChangeNetworkData, "bouncerUuid">
	): string | null {
		if (this.status !== "connected" || !this.irc?.connected) {
			return "Bouncer is not connected.";
		}

		const netId = cleanString(data.netId, 100);
		const current = this.discovered.get(netId);

		if (!current) {
			return "Network not found on bouncer.";
		}

		const wanted: Record<string, string> = {};

		if (typeof data.name === "string") {
			const name = cleanString(data.name, 100);

			if (!name) {
				return "You must specify a network name.";
			}

			wanted.name = name;
		}

		if (typeof data.host === "string") {
			const host = cleanString(data.host, 255).toLowerCase();

			if (!host) {
				return "You must specify a server hostname.";
			}

			wanted.host = host;
		}

		if (data.port !== undefined && data.port !== "") {
			const port = parseInt(String(data.port), 10);

			if (!Number.isInteger(port) || port < 1 || port > 65535) {
				return "Port must be between 1 and 65535.";
			}

			wanted.port = String(port);
		}

		if (typeof data.tls === "boolean") {
			wanted.tls = data.tls ? "1" : "0";
		}

		for (const [field, attr, maxLen] of [
			["nick", "nickname", 100],
			["username", "username", 100],
			["realname", "realname", 300],
		] as const) {
			if (typeof data[field] === "string") {
				// Empty clears it, so the bouncer falls back to its default
				wanted[attr] = cleanString(data[field], maxLen);
			}
		}

		if (typeof data.password === "string" && data.password.length > 0) {
			// The bouncer never lists it, so it always goes out when given
			wanted.pass = data.password.replace(/[\x00\r\n]/g, "").substring(0, 300);
		}

		const changed = Object.fromEntries(
			Object.entries(wanted).filter(
				([key, value]) => key === "pass" || (current[key] ?? "") !== value
			)
		);

		if (Object.keys(changed).length === 0) {
			client.emit("bouncer:network-changed", {uuid: this.uuid, netId});
			return null;
		}

		const timer = setTimeout(() => {
			const idx = this.pendingChanges.findIndex((p) => p.timer === timer);

			if (idx !== -1) {
				this.pendingChanges.splice(idx, 1);
				client.emit("bouncer:error", {
					uuid: this.uuid,
					netId,
					message: `${this.name} didn't answer. Try again.`,
				});
			}
		}, CHANGE_REPLY_TIMEOUT_MS);

		this.pendingChanges.push({
			netId,
			attrs: changed,
			timer,
			onLost: () =>
				client.emit("bouncer:error", {
					uuid: this.uuid,
					netId,
					message: `Lost the connection to ${this.name}. Try again.`,
				}),
		});
		this.irc.raw("BOUNCER", "CHANGENETWORK", netId, serializeBouncerAttrs(changed));

		return null;
	}

	private handleChangeConfirmed(client: Client, netId: string): void {
		const idx = this.pendingChanges.findIndex((p) => p.netId === netId);

		if (idx === -1) {
			return;
		}

		const [pending] = this.pendingChanges.splice(idx, 1);
		clearTimeout(pending.timer);

		// soju leaves cleared attributes out of its update instead of sending
		// them empty, so apply what was asked for
		const known = this.discovered.get(netId);

		if (known) {
			for (const [key, value] of Object.entries(pending.attrs)) {
				if (key === "pass") {
					continue;
				}

				if (value === "") {
					delete known[key];
				} else {
					known[key] = value;
				}
			}
		}

		client.emit("bouncer:network-changed", {uuid: this.uuid, netId});
		client.emitBouncers();
	}

	private clearPendingChanges(): void {
		const lost = this.pendingChanges;
		this.pendingChanges = [];

		for (const pending of lost) {
			clearTimeout(pending.timer);

			// Whoever made the change still waits for its answer
			if (!this.destroyed) {
				pending.onLost();
			}
		}
	}

	updateChildNetworks(client: Client): void {
		const authOptions = buildBouncerAuthOptions({
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
		});

		for (const network of client.networks) {
			if (network.bouncerUuid !== this.uuid) {
				continue;
			}

			network.host = this.host;
			network.port = this.port;
			network.tls = this.tls;
			network.rejectUnauthorized = this.rejectUnauthorized;
			network.sasl = authOptions.sasl;
			network.saslAccount = authOptions.saslAccount;
			network.saslPassword = authOptions.saslPassword;
			network.username = authOptions.username;
			network.password = authOptions.password;

			network.emitTrackerInfo(client);

			if (network.irc) {
				(network as NetworkWithIrcFramework).setIrcFrameworkOptions(client);

				if (network.shouldConnect()) {
					network.irc.connect();
				}
			}
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.clearReconnectTimer();
		this.teardownIrc();
		this.status = "disconnected";
	}

	export(): BouncerConfig {
		const exported: BouncerConfig = {
			uuid: this.uuid,
			name: this.name,
			host: this.host,
			port: this.port,
			tls: this.tls,
			rejectUnauthorized: this.rejectUnauthorized,
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
			syncMode: this.syncMode,
		};

		if (this.syncMode === "manual") {
			exported.enabledNetIds = Array.from(this.enabledNetIds).sort();
		} else if (this.disabledNetIds.size > 0) {
			exported.disabledNetIds = Array.from(this.disabledNetIds).sort();
		}

		if (this.removedNetworks.size > 0) {
			exported.removedNetworks = Object.fromEntries(
				Array.from(this.removedNetworks.entries())
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([netId, {uuid, position}]) => [netId, {uuid, position}])
			);
		}

		return exported;
	}

	getFilteredClone(client: Client): SharedBouncer {
		const attachedNetIds = new Set(
			client.networks
				.filter((n) => n.bouncerUuid === this.uuid && n.bouncerNetId)
				.map((n) => n.bouncerNetId as string)
		);
		const discoveredNetworks: BouncerDiscoveredNetwork[] = Array.from(this.discovered.entries())
			.map(([netId, attrs]) => {
				const parsedPort = attrs.port ? parseInt(attrs.port, 10) : NaN;
				return {
					netId,
					name: attrs.name || attrs.host || netId,
					host: attrs.host || undefined,
					port:
						Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
							? parsedPort
							: undefined,
					// For the edit form; the bouncer never lists the password
					...(attrs.tls ? {tls: attrs.tls !== "0"} : {}),
					...(attrs.nickname ? {nick: attrs.nickname} : {}),
					...(attrs.username ? {username: attrs.username} : {}),
					...(attrs.realname ? {realname: attrs.realname} : {}),
					state: attrs.state || undefined,
					added: attachedNetIds.has(netId),
				};
			})
			.sort((a, b) => {
				const byName = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
				return byName !== 0 ? byName : a.netId.localeCompare(b.netId);
			});

		return {
			uuid: this.uuid,
			name: this.name,
			host: this.host,
			port: this.port,
			tls: this.tls,
			rejectUnauthorized: this.rejectUnauthorized,
			username: this.username,
			authMethod: this.authMethod,
			clientId: this.clientId,
			syncMode: this.syncMode,
			status: this.status,
			error: this.error,
			networkCount: attachedNetIds.size,
			discoveredNetworks,
		};
	}
}

export default Bouncer;
