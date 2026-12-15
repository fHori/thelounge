import _ from "lodash";
import {IrcEventHandler} from "../../client.js";
import {Socket} from "net";

import log from "../../log.js";
import Msg from "../../models/msg.js";
import type Network from "../../models/network.js";
import Helper from "../../helper.js";
import Config from "../../config.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType, ChanState} from "../../../shared/types/chan.js";
import {requestTargets} from "../chathistory.js";
import {detectServerSoftware} from "../serverSoftware.js";

// https://ircv3.net/specs/extensions/monitor — RPL_ISUPPORT MONITOR token.
// null = unsupported, 0 = supported with no limit, N>0 = supported with limit.
// The parameter is optional; without one there is no limit.
function parseMonitorLimit(raw: unknown): number | null {
	if (raw === undefined || raw === null) {
		return null;
	}

	if (raw === true || raw === "") {
		return 0;
	}

	const limit = Number(raw);

	if (!Number.isFinite(limit)) {
		return 0;
	}

	// A limit of zero leaves us nothing to monitor
	return limit > 0 ? limit : null;
}

type CapSupport = Pick<
	Network["serverOptions"],
	"supportsReply" | "supportsTyping" | "supportsAwayNotify"
>;

/**
 * Work out from the capabilities enabled now what this network supports, and
 * update serverOptions. Returns whether anything changed. Some servers send
 * their welcome and ISUPPORT before they acknowledge the capabilities we
 * asked for, so this runs again on every CAP ACK and CAP DEL.
 */
export function refreshCapSupport(
	irc: {network: {supportsTag(tag: string): boolean; cap: {isEnabled(cap: string): boolean}}},
	network: {serverOptions: CapSupport; typingObserved?: boolean}
): boolean {
	const next: CapSupport = {
		supportsReply: irc.network.supportsTag("reply"),
		supportsTyping: irc.network.supportsTag("typing") || Boolean(network.typingObserved),
		supportsAwayNotify: irc.network.cap.isEnabled("away-notify"),
	};

	let changed = false;

	for (const key of Object.keys(next) as (keyof CapSupport)[]) {
		if (network.serverOptions[key] !== next[key]) {
			network.serverOptions[key] = next[key];
			changed = true;
		}
	}

	return changed;
}

/** Copies the offered capability names to serverOptions; returns whether they changed. */
export function refreshAvailableCaps(
	irc: {network: {cap: {available: Map<string, string>}}},
	network: {serverOptions: {availableCaps: string[]}}
): boolean {
	const next = [...irc.network.cap.available.keys()].sort();
	const current = network.serverOptions.availableCaps;

	if (next.length === current.length && next.every((cap, i) => cap === current[i])) {
		return false;
	}

	network.serverOptions.availableCaps = next;
	return true;
}

export default <IrcEventHandler>function (irc, network) {
	network.typingObserved = false;
	network.typingRefusals.reset();

	const sendStatus = () => {
		const status = network.getNetworkStatus();
		const toSend = {
			...status,
			network: network.uuid,
		};

		this.emit("network:status", toSend);
	};

	// Registration completes on RPL_WELCOME, before RPL_ISUPPORT tells us whether
	// this server supports MONITOR, so the initial sync waits for whichever is last.
	let monitorSyncPending = false;

	function syncMonitorList() {
		if (!monitorSyncPending || network.serverOptions.MONITOR === null) {
			return;
		}

		monitorSyncPending = false;

		network.monitorBatch(
			network.channels.filter((chan) => chan.type === ChanType.QUERY).map((chan) => chan.name)
		);
	}

	if (!network.userDisconnected) {
		network.getLobby().pushMessage(
			this,
			new Msg({
				text: "Network created, connecting to " + network.host + ":" + network.port + "...",
			}),
			true
		);
	}

	// SCRAM checks the server too; any other failure the server reports itself
	irc.on("sasl failed", (event: {reason?: string}) => {
		if (event.reason?.startsWith("server_signature")) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: "SCRAM sign-in stopped: the server could not prove it knows your password.",
				}),
				true
			);
		}
	});

	irc.on("registered", () => {
		// The server's name is known now. Through a bouncer it is the only
		// thing that tells which trackers' users chat here.
		network.emitTrackerInfo(this);

		if (network.irc.network.cap.enabled.length > 0) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					text: "Enabled capabilities: " + network.irc.network.cap.enabled.join(", "),
				}),
				true
			);
		}

		// Always restore away message for this network, unless it went out
		// before CAP END already (draft/pre-away)
		if (!irc.network.pre_away) {
			if (network.awayMessage) {
				irc.raw("AWAY", network.awayMessage);
				// Only set generic away message if there are no clients attached
			} else if (this.awayMessage && _.size(this.attachedClients) === 0) {
				irc.raw("AWAY", this.awayMessage);
			}
		}

		let delay = 1000;

		if (Array.isArray(network.commands)) {
			network.commands.forEach((cmd) => {
				setTimeout(() => {
					this.input({
						target: network.getLobby().id,
						text: cmd,
					});
				}, delay);
				delay += 1000;
			});
		}

		network.channels.forEach((chan) => {
			if (chan.type !== ChanType.CHANNEL) {
				return;
			}

			setTimeout(() => {
				network.irc.join(chan.name, chan.key);
			}, delay);
			delay += 1000;
		});

		monitorSyncPending = true;
		syncMonitorList();

		// Fill the gap since the last message we have of each channel and query
		const connectedAt = Date.now();
		void Promise.all(
			network.channels.map((chan) => chan.requestPlayback(this, network, connectedAt))
		).then((newest) => {
			// Then find the conversations that started while we were away
			const since = Math.max(0, ...newest.map((time) => time ?? 0));

			if (network.irc?.connected) {
				requestTargets(network, since);
			}
		});
	});

	irc.on("socket connected", () => {
		network.serverOptions.software = {bouncer: null, server: null};
		network.serverOptions.availableCaps = [];

		if (irc.network.options.PREFIX) {
			network.serverOptions.PREFIX.update(irc.network.options.PREFIX);
		}

		network.getLobby().pushMessage(
			this,
			new Msg({
				text: "Connected to the network.",
			}),
			true
		);

		sendStatus();
	});

	irc.on("close", () => {
		network.getLobby().pushMessage(
			this,
			new Msg({
				text: "Disconnected from the network, and will not reconnect. Use /connect to reconnect again.",
			}),
			true
		);
	});

	let identSocketId;

	irc.on("raw socket connected", (socket: Socket) => {
		let ident = this.name || network.username;

		if (Config.values.useHexIp) {
			ident = Helper.ip2hex(this.config.browser!.ip!);
		}

		identSocketId = this.manager.identHandler.addSocket(socket, ident);
	});

	irc.on("socket close", (error) => {
		if (identSocketId > 0) {
			this.manager.identHandler.removeSocket(identSocketId);
			identSocketId = 0;
		}

		monitorSyncPending = false;
		network.monitorList = [];
		network.toBeMonitored = [];
		// Re-read from RPL_ISUPPORT on the next connection, so nothing is sent
		// before we know this server supports MONITOR
		network.serverOptions.MONITOR = null;
		network.serverOptions.supportsAwayNotify = false;
		// Typing and replies are worked out again for the next connection;
		// until then nothing is sent on the strength of the old one
		network.serverOptions.supportsTyping = false;
		network.serverOptions.supportsReply = false;
		network.typingObserved = false;
		network.typingRefusals.reset();

		network.channels.forEach((chan) => {
			chan.users = new Map();
			chan.state = ChanState.PARTED;

			if (chan.type === ChanType.QUERY) {
				chan.isOnline = null;
				chan.userAway = null;
			}
		});

		if (error) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: `Connection closed unexpectedly: ${
						error instanceof Error
							? error.message
							: typeof error === "string"
								? error
								: "Unknown error"
					}`,
				}),
				true
			);
		}

		if (network.keepNick) {
			// We disconnected without getting our original nick back yet, just set it back locally
			irc.options.nick = irc.user.nick = network.keepNick;

			network.setNick(network.keepNick);
			network.keepNick = null;

			this.emit("nick", {
				network: network.uuid,
				nick: network.nick,
			});
		}

		sendStatus();
	});

	if (Config.values.debug.ircFramework) {
		irc.on("debug", (message) => {
			log.debug(`[${this.name} (${this.id}) on ${network.name} (${network.uuid}]`, message);
		});
	}

	if (Config.values.debug.raw) {
		irc.on("raw", (message) => {
			network.getLobby().pushMessage(
				this,
				new Msg({
					self: !message.from_server,
					type: MessageType.RAW,
					text: message.line,
				}),
				true
			);
		});
	}

	irc.on("socket error", (err) => {
		network.getLobby().pushMessage(
			this,
			new Msg({
				type: MessageType.ERROR,
				text: "Socket error: " + err,
			}),
			true
		);
	});

	irc.on("reconnecting", (data) => {
		network.getLobby().pushMessage(
			this,
			new Msg({
				text: `Disconnected from the network. Reconnecting in ${Math.round(
					data.wait / 1000
				)} seconds… (Attempt ${Number(data.attempt)})`,
			}),
			true
		);
	});

	irc.on("ping timeout", () => {
		network.getLobby().pushMessage(
			this,
			new Msg({
				text: "Ping timeout, disconnecting…",
			}),
			true
		);
	});

	// RPL_MYINFO (004) comes before ISUPPORT, so "server options" below sends this
	irc.on("unknown command", (command) => {
		if (command.command === "004") {
			network.serverOptions.software = detectServerSoftware(
				irc.network.cap.available,
				command.params[2]
			);
		}
	});

	irc.on("server options", (data) => {
		network.serverOptions.PREFIX.update(data.options.PREFIX);

		if (data.options.CHANTYPES) {
			network.serverOptions.CHANTYPES = data.options.CHANTYPES;
		}

		network.serverOptions.NETWORK = data.options.NETWORK;

		// Without a 004, the capabilities alone
		const software = network.serverOptions.software;

		if (!software.bouncer && !software.server) {
			network.serverOptions.software = detectServerSoftware(irc.network.cap.available);
		}

		refreshCapSupport(irc, network);
		refreshAvailableCaps(irc, network);
		network.serverOptions.MONITOR = parseMonitorLimit(data.options.MONITOR);
		syncMonitorList();

		this.emit("network:options", {
			network: network.uuid,
			serverOptions: network.serverOptions,
		});
	});

	// A capability acknowledged (or withdrawn) after ISUPPORT
	const onCapChange = () => {
		const support = refreshCapSupport(irc, network);

		if (refreshAvailableCaps(irc, network) || support) {
			this.emit("network:options", {
				network: network.uuid,
				serverOptions: network.serverOptions,
			});
		}
	};

	irc.on("cap ack", onCapChange);
	irc.on("cap del", () => {
		// Typing seen arriving still holds unless message tags went away
		if (!irc.network.cap.isEnabled("message-tags")) {
			network.typingObserved = false;
		}

		onCapChange();
	});
};
