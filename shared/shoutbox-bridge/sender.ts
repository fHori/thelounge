import {ChanType} from "../types/chan.js";
import {findTracker, type TrackerChannel, type TrackerNetwork} from "../trackers.js";
import {matchers} from "./matchers.js";
import type {BridgeMessage, Matcher} from "./types/matcher.js";

export type BridgedSender = {
	// The bridged user's nick, as the client shows it
	nick: string;
	// The text without the bridge's prefix, if the matcher gives one
	content?: string;
	// The bridge bot's nick, lower case
	bot: string;
	// Id of the tracker the matcher is for
	tracker?: string;
};

/**
 * Who wrote a message a shoutbox bridge bot relayed, or undefined when it
 * isn't one. Only messages in channels are considered, and matchers with a
 * `tracker` only apply on the network/channels configured for that tracker in
 * `trackers`. The client shows the message as this user's, and the server
 * checks the preview blocklist against them as well.
 */
export function bridgedSender(
	message: BridgeMessage,
	network: TrackerNetwork,
	channel: TrackerChannel
): BridgedSender | undefined {
	const bot = message.from?.nick?.toLowerCase();

	if (!message.text || !bot) return undefined;

	// Bridge bots post in channels; a private query is never a bridged message
	if (channel?.type !== ChanType.CHANNEL) return undefined;

	const matcher = matchers.find((m) => {
		if (m.disabled) return false;
		if (!inScope(m, network, channel)) return false;
		if (m.type === "basic") return m.matches.includes(bot);
		if (m.type === "advanced") return m.matches(bot);
		return false;
	});
	if (!matcher) return undefined;

	const edit = matcher.transform(message);
	if (!edit || !edit.nick) return undefined;

	return {nick: sanitizeNick(edit.nick), content: edit.content, bot, tracker: matcher.tracker};
}

/**
 * Whether `matcher` may run on this network/channel. Unscoped matchers (no
 * `tracker`) always may; scoped ones need their tracker in `network.trackers`.
 */
function inScope(matcher: Matcher, network: TrackerNetwork, channel: TrackerChannel) {
	return !matcher.tracker || findTracker(network, channel, matcher.tracker) !== undefined;
}

/**
 * Helper to remove invalid chars from nick string
 *
 * Keeps letters, digits and the IRC nick special characters
 * (underscore, hyphen, square brackets, backslash, backtick, caret, braces and
 * pipe). This is the same set `findNames` treats as part of a nick, so bridged
 * nicks added to the user list can still be matched as mentions.
 */
function sanitizeNick(nick: string) {
	return nick.replaceAll(/[^\p{Letter}\p{Number}_\-[\]\\`^{|}]/gu, "");
}
