import log from "../log.js";
import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Network from "../models/network.js";
import {ChanType} from "../../shared/types/chan.js";
import {isExperimentalEnabled} from "../../shared/experimental.js";
import {
	applyReaction,
	isValidReaction,
	type ReactionTag,
	type Reactions,
} from "../../shared/reactions.js";

export function reactionsEnabled(client: Client) {
	return isExperimentalEnabled(client.config.clientSettings, "experimentalReactions");
}

// Client tags get through to everyone in the channel: message-tags, and
// neither +draft/react nor +reply denied by CLIENTTAGDENY
export function networkSupportsReactions(network: Network) {
	const info = network.irc?.network;
	return !!info && info.supportsTag("draft/react") && info.supportsTag("reply");
}

/**
 * Adds or removes `nick`'s reaction on the message with the tag's msgid: in
 * memory if the message is there, and in storage. Tells the browsers about
 * the result.
 */
export async function receiveReaction(
	client: Client,
	network: Network,
	chan: Chan,
	nick: string,
	tag: ReactionTag
) {
	let reactions: Reactions | null = null;
	const msg = chan.findByMsgid(tag.msgid);

	if (msg) {
		reactions = applyReaction(msg.reactions, tag.reaction, nick, tag.remove);

		if (reactions) {
			msg.reactions = Object.keys(reactions).length ? reactions : undefined;
		}
	}

	// Storage works it out from what it holds, which is the same message
	// when it is in memory too
	if (client.messageProvider && chan.isLoggable()) {
		try {
			const stored = await client.messageProvider.applyReaction(
				network.uuid,
				chan.name,
				tag.msgid,
				tag.reaction,
				nick,
				tag.remove
			);

			if (!msg) {
				reactions = stored;
			}
		} catch (e) {
			log.error(`Could not store a reaction for ${client.name}: ${String(e)}`);
		}
	}

	if (reactions) {
		client.emit("msg:react", {chan: chan.id, msgid: tag.msgid, reactions});
	}
}

/**
 * Sends a reaction from the browser. Without echo-message the server won't
 * send it back, so it is applied here.
 */
export function sendReaction(
	client: Client,
	data: {target?: unknown; msgid?: unknown; reaction?: unknown; remove?: unknown}
) {
	if (!reactionsEnabled(client)) {
		return;
	}

	if (typeof data.target !== "number" || typeof data.msgid !== "string" || !data.msgid) {
		return;
	}

	if (!isValidReaction(data.reaction)) {
		return;
	}

	const found = client.find(data.target);

	if (!found) {
		return;
	}

	const {network, chan} = found;

	if (chan.type !== ChanType.CHANNEL && chan.type !== ChanType.QUERY) {
		return;
	}

	if (!network.irc?.connected || !networkSupportsReactions(network)) {
		return;
	}

	const remove = data.remove === true;
	const tag: ReactionTag = {msgid: data.msgid, reaction: data.reaction, remove};

	network.irc.tagmsg(chan.name, {
		"+reply": tag.msgid,
		[remove ? "+draft/unreact" : "+draft/react"]: tag.reaction,
	});

	if (!network.irc.network.cap.isEnabled("echo-message")) {
		void receiveReaction(client, network, chan, network.irc.user.nick, tag);
	}
}
