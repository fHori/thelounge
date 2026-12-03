import {ChanState, ChanType} from "../../../shared/types/chan";
import type {ClientChan} from "../types";

// Lowercased nicks of each channel's user list, kept while the list is the
// same array of the same length. A bridged message's sender is checked
// against it each time one is shown, which was a search through every user
// of the channel per message.
const known = new WeakMap<
	ClientChan,
	{users: ClientChan["users"]; length: number; nicks: Set<string>}
>();

function nicksOf(channel: ClientChan) {
	let entry = known.get(channel);

	if (!entry || entry.users !== channel.users || entry.length !== channel.users.length) {
		entry = {
			users: channel.users,
			length: channel.users.length,
			nicks: new Set(channel.users.map((u) => u.nick.toLowerCase())),
		};
		known.set(channel, entry);
	}

	return entry;
}

/**
 * Adds a user bridged from a shoutbox to the channel's user list, so their
 * nick autocompletes, unless it is there already. Only for the joined
 * channel the message was said in.
 */
export function addBridgedUser(channel: ClientChan | undefined, nick: string) {
	if (!channel || channel.type !== ChanType.CHANNEL || channel.state !== ChanState.JOINED) {
		return;
	}

	const entry = nicksOf(channel);
	const lower = nick.toLowerCase();

	if (entry.nicks.has(lower)) {
		return;
	}

	channel.users.push({
		nick,
		modes: [],
		lastMessage: Date.now(),
		mode: "",
		away: "",
		isBot: false,
	});
	entry.nicks.add(lower);
	entry.length = channel.users.length;
}
