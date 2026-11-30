import {cleanIrcMessage} from "../../../shared/irc";

// Replies made with the quote button on networks without IRCv3 replies:
//   formatted: \x02nick\x02: \x0314,99"\x1Dquoted\x1D"\x03 reply
//   plain:     nick: (re: "quoted") reply
// Other clients see the quote as text; here it becomes a reply preview.
const formattedStart = /^\x02([^\x02\s]+)\x02: \x0314,99"\x1D/;
const open = '\x0314,99"\x1D';
const close = '\x1D"\x03';
const plain = /^([^\s:"]+): \(re: "([\s\S]*?)"\) ?/;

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

	const match = plain.exec(text);

	if (!match || !match[2]) {
		return null;
	}

	return {nick: match[1], quote: match[2], rest: text.slice(match[0].length)};
}

/** A message's own words, without a quote it starts with */
export function withoutQuote(text: string): string {
	return parseQuoteReply(text)?.rest ?? text;
}

type Quotable = {id: number; time: Date | string | number; text?: string; from?: {nick?: string}};

/** The newest message before `before` that the quote was taken from */
export function findQuoted<T extends Quotable>(
	messages: T[],
	quote: QuoteReply,
	before: number
): T | undefined {
	const nick = quote.nick.toLowerCase();
	const text = cleanIrcMessage(quote.quote);

	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];

		if (
			new Date(m.time).getTime() <= before &&
			m.from?.nick?.toLowerCase() === nick &&
			m.text !== undefined
		) {
			const body = withoutQuote(m.text);

			if (
				m.text === quote.quote ||
				body === quote.quote ||
				cleanIrcMessage(m.text) === text ||
				cleanIrcMessage(body) === text
			) {
				return m;
			}
		}
	}

	return undefined;
}
