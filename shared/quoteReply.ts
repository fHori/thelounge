import {cleanIrcMessage} from "./irc.js";
import {findLinksWithSchema} from "./linkify.js";
import {bridgedSender} from "./shoutbox-bridge/sender.js";
import type {TrackerChannel, TrackerNetwork} from "./trackers.js";
import {MessageType, type SharedMsg} from "./types/msg.js";

// Replies made with the quote button on networks without IRCv3 replies:
//   formatted: \x02nick\x02: \x0314,99"\x1Dquoted\x1D"\x03 reply
//   plain:     nick: (re: "quoted") reply
// Other clients see the quote as text; here it becomes a reply preview.
const formattedStart = /^\x02([^\x02\s]+)\x02: \x0314,99"\x1D/;
const open = '\x0314,99"\x1D';
const close = '\x1D"\x03';
const plainStart = /^([^\s:"]+): \(re: "/;
const plainClose = '")';

export type QuoteReply = {nick: string; quote: string; rest: string};

// Where the quote that starts at `from` ends, counting the quotes inside
// it: quoting a quote reply puts one quote inside another
function closingIndex(text: string, from: number): number {
	let depth = 1;
	let i = from;

	while (i < text.length) {
		const nextOpen = text.indexOf(open, i);
		const nextClose = text.indexOf(close, i);

		if (nextClose === -1) {
			return -1;
		}

		if (nextOpen !== -1 && nextOpen < nextClose) {
			depth++;
			i = nextOpen + open.length;
		} else {
			depth--;

			if (depth === 0) {
				return nextClose;
			}

			i = nextClose + close.length;
		}
	}

	return -1;
}

export function parseQuoteReply(text: string | undefined): QuoteReply | null {
	if (!text) {
		return null;
	}

	const start = formattedStart.exec(text);

	if (start) {
		const end = closingIndex(text, start[0].length);

		if (end > start[0].length) {
			const after = end + close.length;
			let restStart = text[after] === "\x0f" ? after + 1 : after;

			if (text[restStart] === " ") {
				restStart++;
			}

			return {
				nick: start[1],
				quote: text.slice(start[0].length, end),
				rest: text.slice(restStart),
			};
		}

		return null;
	}

	return parsePlain(text);
}

// nick: (re: "quoted") reply. The quoted text may hold `")` itself, so the
// quote ends at the first `")` that leaves its double quotes paired, or the
// first `")` if none does
function parsePlain(text: string): QuoteReply | null {
	const start = plainStart.exec(text);

	if (!start) {
		return null;
	}

	const from = start[0].length;
	let first = -1;
	let end = -1;

	for (let i = text.indexOf(plainClose, from); i !== -1; i = text.indexOf(plainClose, i + 1)) {
		if (i === from) {
			continue;
		}

		if (first === -1) {
			first = i;
		}

		if ((text.slice(from, i).match(/"/g)?.length ?? 0) % 2 === 0) {
			end = i;
			break;
		}
	}

	if (end === -1) {
		end = first;
	}

	if (end === -1) {
		return null;
	}

	const after = end + plainClose.length;

	return {
		nick: start[1],
		quote: text.slice(from, end),
		rest: text.slice(text[after] === " " ? after + 1 : after),
	};
}

/** A message's own words, without a quote it starts with */
export function withoutQuote(text: string): string {
	return parseQuoteReply(text)?.rest ?? text;
}

/**
 * The links of a message that get a preview: not those in a quote it starts
 * with, which have theirs on the quoted message. A bridged message's quote
 * comes after the bridge's prefix.
 */
export function linksToPreview(
	message: Pick<SharedMsg, "type" | "text" | "from" | "replyTo">,
	network: TrackerNetwork | null | undefined,
	channel: TrackerChannel
) {
	const text = message.text || "";
	const links = findLinksWithSchema(cleanIrcMessage(text));

	// A threaded reply shows its text whole, as do notices
	if (
		!links.length ||
		message.replyTo ||
		(message.type !== MessageType.MESSAGE && message.type !== MessageType.ACTION)
	) {
		return links;
	}

	const shown = (network && bridgedSender(message, network, channel)?.content) ?? text;
	const quote = parseQuoteReply(shown);

	return quote ? findLinksWithSchema(cleanIrcMessage(quote.rest)) : links;
}
