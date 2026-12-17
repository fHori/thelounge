import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Msg from "../models/msg.js";
import type Network from "../models/network.js";

// IRCv3 draft/event-playback: chathistory batches also carry the JOIN, PART,
// QUIT, KICK, NICK, TOPIC and MODE lines of a buffer, and soju and the
// znc-ircv3 module may add AWAY and CHGHOST. They are history only: the
// handlers keep them away from the user list, topic, modes, own nick, away
// state and the channel list. https://ircv3.net/specs/extensions/event-playback
export const EVENT_PLAYBACK_CAP = "draft/event-playback";

export type EventBatch = {
	id?: string;
	type?: string;
	params?: string[];
	parent?: EventBatch | null;
};

/** The chathistory batch an event was replayed in, directly or nested. */
export function historyBatch(event: {batch?: EventBatch | null}): EventBatch | undefined {
	for (let batch = event.batch; batch; batch = batch.parent) {
		if (batch.type === "chathistory") {
			return batch;
		}
	}

	return undefined;
}

export function isReplayed(event: {batch?: EventBatch | null}) {
	return historyBatch(event) !== undefined;
}

/**
 * The buffer a replayed event belongs to: the batch's target. QUIT and NICK
 * name no channel, and live they go to every channel the user shares with
 * us; replayed, only to the one whose history is being played back.
 */
export function replayTarget(network: Network, batch: EventBatch): Chan | undefined {
	const target = batch.params?.[0];
	return target ? network.getChannel(target) : undefined;
}

/**
 * Adds a replayed event to a buffer's history, with the server's time and
 * msgid, unless it is already there (replayed again after a reconnect) or
 * from before the user cleared the buffer. It goes past the mass event
 * aggregator, whose bursts are live.
 */
export function pushReplayed(client: Client, network: Network, chan: Chan, msg: Msg) {
	if (msg.msgid && chan.findByMsgid(msg.msgid)) {
		return;
	}

	if (msg.time.getTime() <= client.getHistoryClearedAt(network, chan)) {
		return;
	}

	msg.replayed = true;
	chan.pushMessage(client, msg);
}
