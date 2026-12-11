// What a search query asks for, read the same way by the search box and the
// server's storage:
//
//   word        messages containing it, anywhere (all words must be there)
//   "a phrase"  the phrase as whole words: "cat" doesn't find "category"
//   -word       messages without it; -"a phrase" works too
//   from:nick   messages from that nick (from:"nick" too)
//   -from:nick  not from it
//   has:link    with a link; -has:link without one
//
// The date filters (on:, datebefore:, dateafter:) are read by the storage.

/**
 * The query's words, split on spaces outside quotes: `-"a b" from:x` is
 * `-"a b"` and `from:x`. A quote left open runs to the end.
 */
export function splitSearchWords(query: string): string[] {
	const words: string[] = [];
	let word = "";
	let quoted = false;

	for (const char of query) {
		if (char === '"') {
			quoted = !quoted;
		} else if (/\s/.test(char) && !quoted) {
			if (word) {
				words.push(word);
			}

			word = "";
			continue;
		}

		word += char;
	}

	if (word) {
		words.push(word);
	}

	return words;
}

/** Whether `text` ends inside a quote: a space typed there is part of the phrase */
export function endsInQuote(text: string): boolean {
	return (text.match(/"/g)?.length ?? 0) % 2 === 1;
}

export type SearchText = {text: string; exact: boolean};

/** `"a b"` is the exact "a b", anything else as written */
export function unquote(word: string): SearchText {
	if (!word.startsWith('"')) {
		return {text: word, exact: false};
	}

	const end = word.length > 1 && word.endsWith('"') ? -1 : undefined;
	return {text: word.slice(1, end), exact: true};
}

export type SearchTerms = {
	include: SearchText[];
	exclude: SearchText[];
	from: SearchText | null;
	notFrom: SearchText[];
	link: boolean;
	noLink: boolean;
	// Filters the caller reads itself (on:, datebefore:, dateafter:), the
	// first of each, as written after the colon
	dates: Partial<Record<"on" | "datebefore" | "dateafter", string>>;
};

const dateKeys = ["on", "datebefore", "dateafter"] as const;

/**
 * Reads a query into what it asks for. The first of each filter counts, a
 * later one is just a word to look for, as is a filter the caller turns
 * down with `acceptDate`.
 */
export function parseSearchTerms(
	query: string,
	acceptDate: (key: (typeof dateKeys)[number], value: string) => boolean = () => true
): SearchTerms {
	const terms: SearchTerms = {
		include: [],
		exclude: [],
		from: null,
		notFrom: [],
		link: false,
		noLink: false,
		dates: {},
	};

	for (const word of splitSearchWords(query)) {
		const negated = word.length > 1 && word.startsWith("-");
		const body = negated ? word.slice(1) : word;
		const filter = /^([a-z]+):(.+)$/i.exec(body);
		const key = filter?.[1].toLowerCase();
		const value = filter?.[2] ?? "";

		if (key === "from") {
			const nick = unquote(value);

			if (negated && nick.text) {
				terms.notFrom.push(nick);
				continue;
			}

			if (!negated && nick.text && terms.from === null) {
				terms.from = nick;
				continue;
			}
		}

		if (key === "has" && value.toLowerCase() === "link") {
			if (negated) {
				terms.noLink = true;
				continue;
			}

			if (!terms.link) {
				terms.link = true;
				continue;
			}
		}

		const dateKey = dateKeys.find((k) => k === key);

		if (!negated && dateKey && terms.dates[dateKey] === undefined) {
			if (acceptDate(dateKey, value)) {
				terms.dates[dateKey] = value;
				continue;
			}
		}

		const text = unquote(body);

		if (text.text) {
			(negated ? terms.exclude : terms.include).push(text);
		}
	}

	return terms;
}

const wordChar = /[\p{L}\p{N}_]/u;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrases = new Map<string, RegExp>();

/**
 * Whether `text` has `phrase` as whole words, ignoring case. Only the ends
 * of the phrase that are letters or digits need a word boundary, so
 * "#chan" and "c++" can be searched for too.
 */
export function hasWholePhrase(text: string, phrase: string): boolean {
	let pattern = phrases.get(phrase);

	if (!pattern) {
		const chars = Array.from(phrase);
		const before = wordChar.test(chars[0] ?? "") ? "(?<![\\p{L}\\p{N}_])" : "";
		const after = wordChar.test(chars[chars.length - 1] ?? "") ? "(?![\\p{L}\\p{N}_])" : "";
		pattern = new RegExp(before + escapeRegExp(phrase) + after, "iu");

		if (phrases.size > 100) {
			phrases.clear();
		}

		phrases.set(phrase, pattern);
	}

	return pattern.test(text);
}
