import {computed, reactive, type ComputedRef} from "vue";
import socket from "./socket";
import type {ClientChan} from "./types";
import type {ReplyParent} from "../../shared/types/msg";

// The msgids of each channel's loaded messages, one set shared by all of its
// replies: each reply looking through every message for its parent cost
// replies × messages on every message that arrived
const loadedMsgids = new WeakMap<ClientChan, ComputedRef<Set<string>>>();

export function msgidsOf(channel: ClientChan): Set<string> {
	let ids = loadedMsgids.get(channel);

	if (!ids) {
		ids = computed(() => {
			const set = new Set<string>();

			for (const message of channel.messages) {
				if (message.msgid) {
					set.add(message.msgid);
				}
			}

			return set;
		});
		loadedMsgids.set(channel, ids);
	}

	return ids.value;
}

// Parents the server looked up for replies whose parent isn't loaded, by
// channel and msgid. null: the server doesn't have it.
const found = reactive(new Map<string, ReplyParent | null>());
const asked = new Set<string>();

const key = (chanId: number, msgid: string) => `${chanId} ${msgid}`;

export function lookedUpParent(chanId: number, msgid: string): ReplyParent | null | undefined {
	return found.get(key(chanId, msgid));
}

export function askForParent(chanId: number, msgid: string) {
	const k = key(chanId, msgid);

	if (!asked.has(k)) {
		asked.add(k);
		socket.emit("msg:parent", {target: chanId, msgid});
	}
}

// Channel ids start over when the server restarts
export function forgetParents() {
	found.clear();
	asked.clear();
}

socket.on("msg:parent", (data) => {
	found.set(key(data.chan, data.msgid), data.parent);
});
