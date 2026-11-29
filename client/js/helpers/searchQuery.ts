// The search box shows filters as chips, but the query sent to the server
// stays plain text ("from:nick datebefore:2026-11-01 words"), which the
// server's storage parses the same way: the first of each filter counts, a
// later one is just a search word.

export type SearchFilterKey = "from" | "before" | "after";

export type SearchFilter = {key: SearchFilterKey; value: string};

// What each chip key is called in the query text
const queryKeys: Record<SearchFilterKey, string> = {
	from: "from",
	before: "datebefore",
	after: "dateafter",
};

export const filterKeys = Object.keys(queryKeys) as SearchFilterKey[];

const isValidDate = (value: string) => !Number.isNaN(new Date(value).getTime());

/** The filter a word sets, if it's one; "before:" and "datebefore:" both work */
export function filterFromWord(word: string): SearchFilter | null {
	const match = /^(from|before|after|datebefore|dateafter):(.+)$/i.exec(word);

	if (!match) {
		return null;
	}

	const name = match[1].toLowerCase().replace(/^date/, "") as SearchFilterKey;
	const value = match[2];

	if (name !== "from" && !isValidDate(value)) {
		return null;
	}

	return {key: name, value};
}

export function parseSearch(query: string): {filters: SearchFilter[]; text: string} {
	const filters: SearchFilter[] = [];
	const words: string[] = [];

	for (const word of query.split(" ")) {
		const filter = filterFromWord(word);

		if (filter && !filters.some((f) => f.key === filter.key)) {
			filters.push(filter);
		} else if (word) {
			words.push(word);
		}
	}

	return {filters, text: words.join(" ")};
}

export function serializeSearch(filters: SearchFilter[], text: string): string {
	return [...filters.map((f) => `${queryKeys[f.key]}:${f.value}`), text.trim()]
		.filter(Boolean)
		.join(" ");
}

/** YYYY-MM-DD for a day this many days ago, in local time */
export function daysAgo(days: number, now = new Date()): string {
	const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
