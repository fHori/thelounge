import type {SharedMsg} from "../../../../shared/types/msg";
import type {ClientChan, ClientNetwork} from "../../types";
import {toRaw} from "vue";
import {bridgedSender} from "../../../../shared/shoutbox-bridge/sender";

/**
 * Parse message aganst `Matchers` and edit the Nick and Content based on `transform` results.
 * Only messages in channels are considered, and matchers with a `tracker` only
 * apply on the network/channels configured for that tracker in `trackers`.
 */
export function parser(
	originalMessage: SharedMsg,
	network: Pick<ClientNetwork, "trackers">,
	channel: Pick<ClientChan, "type" | "name"> | undefined
) {
	const sender = bridgedSender(originalMessage, network, channel);

	if (!sender) return originalMessage;

	// Shallow copy: only `text` and `from` are replaced below, and `previews`
	// has to stay the same reactive array the store updates
	const message = {...toRaw(originalMessage)};
	message.text = sender.content ?? message.text;
	message.from = {
		...message.from!,
		nick: sender.nick,
		mode: "",
		shoutbox: true,
		original_nick: sender.bot,
		// Whose user this is, so their profile can be linked
		tracker: sender.tracker,
	};

	return message;
}
