import {cleanIrcMessage} from "../../../shared/irc";

// Replies made with the quote button on networks without IRCv3 replies:
//   formatted: \x02nick\x02: \x0314,99"\x1Dquoted\x1D"\x03 reply
//   plain:     nick: (re: "quoted") reply
// Other clients see the quote as text; here it becomes a reply preview.
const formattedStart = /^\x02([^\x02\s]+)\x02: \x0314,99"\x1D/;
const open = '\x0314,99"\x1D';
const close = '\x1D"\x03';
const plainStart = /^([^\s:"]+): \(re: "/;
const plainClose = '")';

// Longest quote sent, in UTF-8 bytes: a line is split at about 350 bytes,
// and a quote cut in two by that split can't be read on either side
export const QUOTE_MAX = 120;
const ELLIPSIS = "\u2026";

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

/** A message's own words, without a quote it starts with */
export function withoutQuote(text: string): string {
	return parseQuoteReply(text)?.rest ?? text;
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
