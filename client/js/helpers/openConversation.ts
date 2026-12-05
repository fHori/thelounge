import socket from "../socket";
import {switchToChannel} from "../router";
import {ChanType} from "../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../types";

/** Sends `text` to a channel or conversation, as if typed into its input. */
export function sendMessage(channel: ClientChan, text: string) {
	if (text.trim()) {
		socket.emit("input", {target: channel.id, text});
	}
}

/** Opens the conversation with `nick` (starting it if needed), sending `text` if given. */
export function openConversation(network: ClientNetwork, nick: string, text = "") {
	const message = text.trim();
	const query = network.channels.find(
		(c) => c.type === ChanType.QUERY && c.name.toLowerCase() === nick.toLowerCase()
	);

	if (query) {
		sendMessage(query, message);
		switchToChannel(query);
		return;
	}

	// /query opens it on the server, which switches to it; the lobby is always there
	socket.emit("input", {
		target: network.channels[0].id,
		text: `/query ${nick}${message ? " " + message : ""}`,
	});
}
