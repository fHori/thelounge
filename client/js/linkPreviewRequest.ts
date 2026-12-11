import {toRaw} from "vue";
import socket from "./socket";
import {ClientChan, ClientMessage, ClientNetwork} from "./types";
import {MessageType} from "../../shared/types/msg";
import {findLinksWithSchema} from "../../shared/linkify";
import {clampPreviewsPerMessage} from "../../shared/settings";
import {cleanIrcMessage} from "../../shared/irc";
import {isChannelPreviewBlocked, isPreviewBlocked} from "./previewBlocklist";

/**
 * Asks the server for the preview of a link that has none. Asked quietly, a
 * link with nothing to show comes back as a hidden "none" preview instead of
 * an error.
 */
export function requestLinkPreview(
	chan: ClientChan,
	message: ClientMessage,
	link: string,
	quiet = false
) {
	// Stands in until the server answers, which hides the link's arrow
	message.previews?.push({
		type: "loading",
		head: "",
		body: "",
		thumb: "",
		size: -1,
		link,
		shown: true,
	});

	socket.emit("msg:preview:fetch", {
		target: chan.id,
		msgId: message.id,
		time: new Date(message.time).getTime(),
		link,
		quiet,
	});
}

// Messages whose links all have a preview or were asked for: their previews
// are never taken away on the client, so they needn't be looked at again
const covered = new WeakSet<ClientMessage>();

/**
 * Asks for the previews of every loaded link in the channel that has none,
 * such as history from before the server last started. Each answer, even
 * "nothing to show", stays on the message, so a link is asked for once for as
 * long as its message is loaded.
 */
export function requestHistoryPreviews(
	chan: ClientChan,
	previewsPerMessage: unknown,
	network?: ClientNetwork
) {
	if (isChannelPreviewBlocked(network, chan.name)) {
		return;
	}

	const perMessage = clampPreviewsPerMessage(previewsPerMessage);

	// Newest first, so what is on screen after opening the channel comes first
	for (let i = chan.messages.length - 1; i >= 0; i--) {
		const message = chan.messages[i];

		if (
			covered.has(toRaw(message)) ||
			!message.previews ||
			(message.type !== MessageType.MESSAGE && message.type !== MessageType.ACTION)
		) {
			continue;
		}

		// The links the server previews for a new message
		const links = findLinksWithSchema(cleanIrcMessage(message.text || "")).slice(0, perMessage);

		for (const {link} of links) {
			if (
				!message.previews.some((preview) => preview.link === link) &&
				!isPreviewBlocked(message, link, network)
			) {
				requestLinkPreview(chan, message, link, true);
			}
		}

		covered.add(toRaw(message));
	}
}
