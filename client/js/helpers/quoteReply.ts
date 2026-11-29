import {cleanIrcMessage} from "../../../shared/irc";

// Replies made with the quote button on networks without IRCv3 replies:
//   formatted: \x02nick\x02: \x0314,99"\x1Dquoted\x1D"\x03 reply
//   plain:     nick: (re: "quoted") reply
// Other clients see the quote as text; here it becomes a reply preview.
const formatted = /^\x02([^\x02\s]+)\x02: \x0314,99"\x1D([\s\S]*?)\x1D"\x03 ?/;
const plain = /^([^\s:"]+): \(re: "([\s\S]*?)"\) ?/;

export type QuoteReply = {nick: string; quote: string; rest: string};

export function parseQuoteReply(text: string | undefined): QuoteReply | null {
	if (!text) {
		return null;
	}

	const match = formatted.exec(text) ?? plain.exec(text);

	if (!match || !match[2]) {
		return null;
	}

	return {nick: match[1], quote: match[2], rest: text.slice(match[0].length)};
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
			m.text !== undefined &&
			(m.text === quote.quote || cleanIrcMessage(m.text) === text)
		) {
			return m;
		}
	}

	return undefined;
}
