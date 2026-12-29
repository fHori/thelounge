import {IrcEventHandler} from "../../client.js";
import {foldName} from "../../../shared/metadata.js";
import {isReplayed, type EventBatch} from "../eventPlayback.js";
import {
	echoReply,
	enabledMetadataCap,
	isChannelName,
	isRelevantUser,
	keysToSubscribe,
	metadataEnabled,
	metadataFor,
	metadataState,
	parseMetadataCap,
	scheduleUpdate,
	userOffline,
	userOnline,
	watchUnseen,
} from "../metadata.js";

type MetadataEvent = {
	target: string;
	key: string;
	value: string | null;
	push: boolean;
	batch?: {type: string; params: string[]};
};

export default <IrcEventHandler>function (irc, network) {
	// eslint-disable-next-line @typescript-eslint/no-this-alias -- like the other handlers
	const client = this;
	const state = () => metadataFor(network);
	const active = () => metadataEnabled(client) && !!enabledMetadataCap(irc);

	const changed = () => scheduleUpdate(client, network);

	// The nick rules the browsers were last told, which their lookups use
	let sentCasemapping = "";

	// Browsers ignore updates for a network until they have its state
	const sendState = () => {
		const data = metadataState(client, network);
		sentCasemapping = data.casemapping;

		if (metadataEnabled(client)) {
			client.emit("metadata:state", data);
		}
	};

	irc.on("registered", () => {
		const cap = enabledMetadataCap(irc);
		const meta = state();
		meta.reset();
		sendState();

		if (!cap || !metadataEnabled(client)) {
			return;
		}

		const keys = keysToSubscribe(parseMetadataCap(irc.network.cap.available.get(cap)));

		if (keys.length > 0) {
			irc.raw("METADATA", "*", "SUB", ...keys);
			// Our own keys: Ergo leaves them out of the sync that follows
			irc.raw("METADATA", "*", "LIST");
		}
	});

	// Nothing is kept across connections: the server sends it all again
	irc.on("socket close", () => {
		const meta = state();
		const had = meta.users.size > 0 || meta.channels.size > 0;
		meta.reset();

		if (had && metadataEnabled(client)) {
			client.emit("metadata:state", {
				network: network.uuid,
				casemapping: meta.casemapping,
				users: {},
				channels: {},
			});
		}
	});

	irc.on("server options", () => {
		const casemapping = String(irc.network.supports("CASEMAPPING") || "rfc1459");
		const meta = state();

		if (meta.casemapping !== casemapping) {
			meta.casemapping = casemapping;

			for (const map of [meta.users, meta.channels]) {
				const entries = [...map.values()];
				map.clear();
				entries.forEach((entry) => map.set(foldName(entry.name, casemapping), entry));
			}
		}

		// Not only when changed above: with no users yet, state() updates it
		if (sentCasemapping !== casemapping) {
			sendState();
		}
	});

	irc.on("metadata subs", (data: {action: string; keys: string[]}) => {
		const subscribed = state().subscribed;

		if (data.action === "unsub") {
			data.keys.forEach((key) => subscribed.delete(key));
		} else {
			data.keys.forEach((key) => subscribed.add(key));
		}
	});

	irc.on("metadata", (data: MetadataEvent) => {
		if (!active()) {
			return;
		}

		const own = irc.user.nick;
		// "*" is us, in replies before and after registration
		const target = data.target === "*" ? own : data.target;

		if (!data.push) {
			echoReply(client, network, data.target, data.key, data.value);
		}

		const isChannel = isChannelName(network, target);

		if (isChannel) {
			if (!network.getChannel(target)) {
				return;
			}
		} else if (!data.batch && !state().same(target, own) && !isRelevantUser(network, target)) {
			// Someone we share nothing with: shown in a reply, not kept. Batches
			// are the server's choice (on JOIN it comes before the names list).
			return;
		}

		if (state().set(target, data.key, data.value, isChannel)) {
			changed();

			if (!isChannel) {
				watchUnseen(client, network, target);
			}
		}
	});

	irc.on("metadata sync later", (data: {target: string; retryAfter: number | null}) => {
		if (!active()) {
			return;
		}

		const meta = state();
		const folded = meta.fold(data.target);
		const delay = meta.nextSyncDelay(data.target, data.retryAfter);

		clearTimeout(meta.syncTimers.get(folded));
		meta.syncTimers.delete(folded);

		if (delay === null) {
			return;
		}

		meta.syncTimers.set(
			folded,
			setTimeout(() => {
				meta.syncTimers.delete(folded);

				if (!irc.connection?.connected) {
					return;
				}

				if (isChannelName(network, data.target) && !network.getChannel(data.target)) {
					return;
				}

				irc.raw("METADATA", data.target, "SYNC");
			}, delay)
		);
	});

	irc.on("batch start metadata", (batch: {params: string[]}) => {
		if (batch.params[0]) {
			state().synced(batch.params[0]);
		}
	});

	// Replayed history says nothing about who is here now
	irc.on("nick", (data: {nick: string; new_nick: string; batch?: EventBatch}) => {
		if (isReplayed(data)) {
			return;
		}

		const meta = state();

		if (meta.users.size === 0 && meta.lookedUp.size === 0) {
			return;
		}

		meta.rename(data.nick, data.new_nick);
		changed();
	});

	irc.on("quit", (data: {nick: string; batch?: EventBatch}) => {
		if (isReplayed(data) || state().same(data.nick, irc.user.nick)) {
			return;
		}

		state().removeUser(data.nick);
		changed();
	});

	irc.on("users offline", (data: {nicks: string[]}) =>
		data.nicks.forEach((nick) => userOffline(client, network, nick))
	);
	irc.on("users online", (data: {nicks: string[]}) =>
		data.nicks.forEach((nick) => userOnline(client, network, nick))
	);

	const left = (nick: string, channel: string) => {
		const meta = state();

		if (state().same(nick, irc.user.nick)) {
			// We left: forget the channel, and everyone we no longer see
			meta.removeChannel(channel);

			for (const entry of [...meta.users.values()]) {
				if (
					!state().same(entry.name, irc.user.nick) &&
					!isRelevantUser(network, entry.name)
				) {
					meta.removeUser(entry.name);
				} else {
					watchUnseen(client, network, entry.name);
				}
			}
		} else if (!isRelevantUser(network, nick)) {
			meta.removeUser(nick);
		} else {
			watchUnseen(client, network, nick);
		}

		changed();
	};

	irc.on("part", (data: {nick: string; channel: string; batch?: EventBatch}) => {
		if (!isReplayed(data)) {
			left(data.nick, data.channel);
		}
	});
	irc.on("kick", (data: {kicked: string; channel: string; batch?: EventBatch}) => {
		if (!isReplayed(data)) {
			left(data.kicked, data.channel);
		}
	});

	irc.on("channel rename", (data: {channel: string; new_channel: string; batch?: EventBatch}) => {
		if (!isReplayed(data)) {
			state().renameChannel(data.channel, data.new_channel);
			changed();
		}
	});
};
