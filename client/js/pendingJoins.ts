import {getCurrentScope, onScopeDispose, reactive} from "vue";
import socket from "./socket";
import {store} from "./store";
import {MessageType, type SharedMsg} from "../../shared/types/msg";

/** How long a join from a channel browser shows as under way without a reply */
export const pendingJoinMs = 15000;

const key = (network: string, channel: string) => `${network} ${channel.toLowerCase()}`;

/**
 * Joins asked for from a channel browser that haven't gone through yet. An entry
 * goes when the caller sees the channel joined, when the server refuses the
 * join (invite only, banned, full, wrong key), or after a while without a reply.
 */
export function usePendingJoins(timeoutMs = pendingJoinMs) {
	const pending = reactive(new Set<string>());
	const timers = new Map<string, ReturnType<typeof setTimeout>>();

	const drop = (k: string) => {
		clearTimeout(timers.get(k));
		timers.delete(k);
		pending.delete(k);
	};

	const add = (network: string, channel: string) => {
		const k = key(network, channel);
		drop(k);
		pending.add(k);
		timers.set(
			k,
			setTimeout(() => drop(k), timeoutMs)
		);
	};

	const done = (network: string, channel: string) => drop(key(network, channel));
	const has = (network: string, channel: string) => pending.has(key(network, channel));
	const clear = () => [...pending].forEach(drop);

	// A refused join comes back as an error naming the channel, in the lobby
	const onMsg = (data: {chan: number; msg: SharedMsg}) => {
		if (data.msg?.type !== MessageType.ERROR || typeof data.msg.channel !== "string") {
			return;
		}

		const network = store.getters.findChannel(data.chan)?.network;

		if (network) {
			done(network.uuid, data.msg.channel);
		}
	};

	socket.on("msg", onMsg);

	if (getCurrentScope()) {
		onScopeDispose(() => {
			socket.off("msg", onMsg);
			clear();
		});
	}

	return {add, done, has, clear, onMsg};
}
