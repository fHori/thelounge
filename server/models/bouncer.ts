import crypto from "crypto";
import IrcFramework, {Client as IRCClient} from "irc-framework";
import {
	BouncerAddNetworkData,
	BouncerAuthMethod,
	BouncerDiscoveredNetwork,
	BouncerStatus,
	BouncerSyncMode,
	SharedBouncer,
} from "../../shared/types/bouncer.js";
import type Client from "../client.js";
import Config from "../config.js";
import log from "../log.js";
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
};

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

const MAX_RECONNECT_WAIT_MS = 300_000;
const BASE_RECONNECT_WAIT_MS = 2_000;

function cleanString(value: unknown, maxLen = 300): string {
	return typeof value === "string"
		? value
				.replace(/[\x00\r\n]/g, "")
				.trim()
				.substring(0, maxLen)
		: "";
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
		this.enabledNetIds = new Set(
			Array.isArray(attr.enabledNetIds)
				? attr.enabledNetIds.filter(
						(id): id is string => typeof id === "string" && id.length > 0
					)
				: []
		);
		this.name = cleanString(attr.name, 100) || this.host;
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
		this.error = null;
		this.status = "connecting";

		const irc = ircFactory
			? ircFactory()
			: new IrcFramework.Client({
					version: false,
					outgoing_addr: Config.values.bind,
					auto_reconnect: false,
				});

		this.irc = irc;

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

		irc.requestCap([BOUNCER_NETWORKS_CAP, BOUNCER_NETWORKS_NOTIFY_CAP]);

		this.bindControlEvents(irc, client);
		client.emitBouncers();
		irc.connect();
	}

	private bindControlEvents(irc: IRCClient, client: Client): void {
		irc.on("connecting", () => {
			if (this.destroyed || this.irc !== irc) {
				return;
			}

			this.status = "connecting";
			this.error = null;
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
			(reply: {type?: string; command?: string; code?: string; description?: string}) => {
				if (this.destroyed || this.irc !== irc) {
					return;
				}

				if (reply?.type === "FAIL" && reply?.command?.toUpperCase() === "BOUNCER") {
					client.emit("bouncer:error", {
						uuid: this.uuid,
						message: reply.description || reply.code || "Bouncer command failed.",
					});
				}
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

			if (!this.authFailed && !this.unsupported) {
				this.status = "disconnected";
				client.emitBouncers();
				this.scheduleReconnect(client);
			}
		});
	}

	private scheduleReconnect(client: Client): void {
		if (this.destroyed || this.unsupported || this.authFailed || this.reconnectTimer) {
			return;
		}

		const attempt = this.reconnectAttempts;
		this.reconnectAttempts++;
		const backoff = Math.min(
			MAX_RECONNECT_WAIT_MS,
			BASE_RECONNECT_WAIT_MS * Math.pow(2, attempt)
		);
		const jitter = Math.floor(Math.random() * 2000);
		const delay = backoff + jitter;

		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;

			if (!this.destroyed && !this.unsupported && !this.authFailed) {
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

	private connectChildNetwork(
		client: Client,
		netId: string,
		attrs: Record<string, string>
	): void {
		const displayName = attrs.name || attrs.host || netId;
		const authOptions = buildBouncerAuthOptions({
			username: this.username,
			password: this.password,
			authMethod: this.authMethod,
			clientId: this.clientId,
		});

		const formData: NetworkFormData = {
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
		};

		client.connectToNetwork(formData, false);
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

	reconcileSnapshot(client: Client, snapshot: Map<string, Record<string, string>>): void {
		this.discovered.clear();

		for (const [netId, attrs] of snapshot.entries()) {
			this.discovered.set(netId, {...attrs});
		}

		let enabledChanged = false;

		for (const netId of Array.from(this.enabledNetIds)) {
			if (!snapshot.has(netId)) {
				this.enabledNetIds.delete(netId);
				enabledChanged = true;
			}
		}

		for (const [netId, attrs] of snapshot.entries()) {
			const existing = client.networks.find(
				(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
			);

			if (existing) {
				this.syncExistingName(client, existing, attrs);

				if (this.syncMode === "manual" && !this.enabledNetIds.has(netId)) {
					this.enabledNetIds.add(netId);
					enabledChanged = true;
				}
			} else if (this.syncMode === "auto" || this.enabledNetIds.has(netId)) {
				this.connectChildNetwork(client, netId, attrs);
			}
		}

		const stale = client.networks.filter(
			(n) => n.bouncerUuid === this.uuid && n.bouncerNetId && !snapshot.has(n.bouncerNetId)
		);

		for (const network of stale) {
			client.removeNetwork(network);
		}

		if (enabledChanged) {
			client.save();
		}

		client.emitBouncers();
	}

	handleNetworkUpsert(client: Client, netId: string, attrs: Record<string, string>): void {
		const merged = {...(this.discovered.get(netId) ?? {}), ...attrs};
		this.discovered.set(netId, merged);

		const existing = client.networks.find(
			(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
		);

		if (existing) {
			this.syncExistingName(client, existing, attrs);
			client.emitBouncers();
			return;
		}

		if (this.syncMode === "manual" && !this.enabledNetIds.has(netId)) {
			if (this.consumePendingAddMatch(merged)) {
				this.enabledNetIds.add(netId);
			}
		}

		if (this.syncMode === "auto" || this.enabledNetIds.has(netId)) {
			this.connectChildNetwork(client, netId, merged);
		}

		client.emitBouncers();
	}

	handleNetworkDeleted(client: Client, netId: string): void {
		this.discovered.delete(netId);
		const hadEnabled = this.enabledNetIds.delete(netId);

		const existing = client.networks.find(
			(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
		);

		if (existing) {
			client.removeNetwork(existing);
		} else if (hadEnabled) {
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

		const existing = client.networks.find(
			(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
		);

		if (existing) {
			client.save();
			client.emitBouncers();
			return null;
		}

		this.connectChildNetwork(client, netId, attrs);
		client.emitBouncers();
		return null;
	}

	detachDiscoveredNetwork(client: Client, netId: string): boolean {
		this.enabledNetIds.delete(netId);

		const existing = client.networks.find(
			(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
		);

		if (existing) {
			client.removeNetwork(existing);
		} else {
			client.save();
		}

		client.emitBouncers();
		return true;
	}

	syncAllDiscovered(client: Client): void {
		for (const [netId, attrs] of this.discovered.entries()) {
			const existing = client.networks.find(
				(n) => n.bouncerUuid === this.uuid && n.bouncerNetId === netId
			);

			if (!existing) {
				this.connectChildNetwork(client, netId, attrs);
			}
		}

		client.emitBouncers();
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

				if (!network.userDisconnected) {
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
