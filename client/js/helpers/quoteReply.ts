import {cleanIrcMessage} from "../../../shared/irc";
import {parseQuoteReply, withoutQuote, type QuoteReply} from "../../../shared/quoteReply";

export {parseQuoteReply, withoutQuote};

// Longest quote sent, in UTF-8 bytes: a line is split at about 350 bytes,
// and a quote cut in two by that split can't be read on either side
export const QUOTE_MAX = 120;
const ELLIPSIS = "\u2026";

/**
 * What the quote button puts in front of a reply. A long message is quoted
 * shortened, without its formatting, so the quote fits on one line.
 */
export function buildQuote(nick: string, content: string, plainText = false): string {
	const clean = cleanIrcMessage(content);
	const quoted = new TextEncoder().encode(clean).length > QUOTE_MAX ? shorten(clean) : content;

	return plainText
		? `${nick}: (re: "${quoted}") `
		: `\x02${nick}\x02: \x0314,99"\x1D${quoted}\x1D"\x03\x0f `;
}

// As many whole characters as fit in QUOTE_MAX bytes with the ellipsis
function shorten(text: string): string {
	const encoder = new TextEncoder();
	let bytes = encoder.encode(ELLIPSIS).length;
	let out = "";

	for (const char of text) {
		bytes += encoder.encode(char).length;

		if (bytes > QUOTE_MAX) {
			break;
		}

		out += char;
	}

	return out.trimEnd() + ELLIPSIS;
}

/** The first words of a quote, to search for it */
export function quoteSearchWords(quote: string): string {
	return cleanIrcMessage(withoutQuote(quote))
		.replace(/\u2026$/, "")
		.split(/\s+/)
		.slice(0, 8)
		.join(" ");
}

type Quotable = {id: number; time: Date | string | number; text?: string; from?: {nick?: string}};

/**
 * The newest message before `before` that the quote was taken from. `view`
 * gives a message as it's shown (a shoutbox bridge's message as its user's),
 * which is what the quote button quoted.
 */
export function findQuoted<T extends Quotable>(
	messages: T[],
	quote: QuoteReply,
	before: number,
	view: (message: T) => Quotable = (message) => message
): T | undefined {
	const nick = quote.nick.toLowerCase();
	const text = cleanIrcMessage(quote.quote);
	// A long message is quoted shortened, ending in an ellipsis
	const prefix = text.endsWith(ELLIPSIS) ? text.slice(0, -ELLIPSIS.length).trimEnd() : null;

	const matches = (candidate: string) =>
		candidate === text || (prefix !== null && prefix !== "" && candidate.startsWith(prefix));

	let shortened: T | undefined;

	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];

		if (new Date(m.time).getTime() > before) {
			continue;
		}

		const shown = view(m);

		if (shown.from?.nick?.toLowerCase() !== nick || shown.text === undefined) {
			continue;
		}

		const body = withoutQuote(shown.text);
		const texts = [cleanIrcMessage(shown.text), cleanIrcMessage(body)];

		// A message that is the quote word for word beats one it may be cut from
		if (shown.text === quote.quote || body === quote.quote || texts.includes(text)) {
			return m;
		}

		if (!shortened && texts.some(matches)) {
			shortened = m;
		}
	}

	return shortened;
}

// Whether a message already starts by naming someone ("nick: …", "@nick …")
export function startsWithNick(text: string, nick: string): boolean {
	const body = text.replace(/^@/, "");

	if (body.slice(0, nick.length).toLowerCase() !== nick.toLowerCase()) {
		return false;
	}

	// The nick ends there: what follows can't be part of a nick
	return !/^[\p{L}\p{N}_\-[\]\\`^{}|]/u.test(body.slice(nick.length));
}
