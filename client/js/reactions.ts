import {reactive} from "vue";
import socket from "./socket";
import eventbus from "./eventbus";
import {hasReacted, type Reactions} from "../../shared/reactions";
import {MessageType} from "../../shared/types/msg";
import {ChanType} from "../../shared/types/chan";
import type {ClientChan, ClientMessage, ClientNetwork} from "./types";

// Messages are not reactive (see markMsgRaw), so reactions that change
// after a message arrived are kept here, by channel and msgid
const changed = reactive(new Map<string, Reactions>());
const key = (chanId: number, msgid: string) => `${chanId} ${msgid}`;

export function reactionsOf(chanId: number | undefined, message: ClientMessage) {
	if (chanId !== undefined && message.msgid) {
		return changed.get(key(chanId, message.msgid)) ?? message.reactions;
	}

	return message.reactions;
}

export function setReactions(channel: ClientChan, msgid: string, reactions: Reactions) {
	changed.set(key(channel.id, msgid), reactions);

	// So a row drawn again later starts from them too
	for (const message of channel.messages) {
		if (message.msgid === msgid) {
			message.reactions = reactions;
		}
	}
}

export function canReact(
	enabled: boolean,
	network: ClientNetwork,
	channel: ClientChan | undefined,
	message: ClientMessage
) {
	return (
		enabled &&
		!!message.msgid &&
		!!channel &&
		(channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY) &&
		network.serverOptions.supportsReact &&
		network.status.connected &&
		(message.type === MessageType.MESSAGE || message.type === MessageType.ACTION)
	);
}

export function toggleReaction(
	network: ClientNetwork,
	channel: ClientChan,
	msgid: string,
	reaction: string
) {
	const reactions =
		changed.get(key(channel.id, msgid)) ??
		channel.messages.find((m) => m.msgid === msgid)?.reactions;

	socket.emit("msg:react", {
		target: channel.id,
		msgid,
		reaction,
		remove: hasReacted(reactions, reaction, network.nick),
	});
}

// Opens the emoji picker of the message input to react to a message
export function pickReaction(msgid: string) {
	eventbus.emit("reaction:pick", msgid);
}
