import type {ClientMessage} from "../types";
import {MessageType} from "../../../shared/types/msg";

/**
 * Error replies (400 to 599) that nothing handles come as a number and its
 * parameters. The last one says what went wrong, so they read as errors: "#rules: You
 * can't join this channel" instead of "[481] #rules You can't join this channel".
 */
export function asServerError(message: ClientMessage): ClientMessage {
	const params = message.params ?? [];

	if (
		message.type !== MessageType.UNHANDLED ||
		!/^[45]\d\d$/.test(message.command ?? "") ||
		params.length === 0
	) {
		return message;
	}

	const about = params.slice(0, -1).join(" ");
	const reason = params[params.length - 1];

	return {
		...message,
		type: MessageType.ERROR,
		text: about ? `${about}: ${reason}` : reason,
	};
}
