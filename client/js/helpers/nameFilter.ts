// Filtering a list by name (the user list, direct messages, jump to): a word
// matches loosely, its letters in order ("hri" finds hori); "hori" in quotes
// is that name only; -word leaves out names containing it, -"hori" just that
// name. Several words or names show any of them.

import {match as fuzzyMatch} from "fuzzy";
import escape from "lodash/escape.js";
import {splitSearchWords, unquote} from "../../../shared/searchTerms";

export type NameFilterResult<T> = {
	original: T;
	// The name with the matched letters wrapped in pre/post. With pre or post
	// set it is HTML: the name itself is escaped.
	string: string;
	score: number;
	index: number;
};

export function filterByName<T>(
	query: string,
	items: T[],
	opts: {extract: (item: T) => string; pre?: string; post?: string}
): NameFilterResult<T>[] {
	// Markers that can't be in a nick wrap the matches; the name is escaped
	// and the markers swapped for pre/post only at the end
	const html = Boolean(opts.pre || opts.post);
	const pre = html ? "\u0001" : "";
	const post = html ? "\u0002" : "";
	const render = (text: string) =>
		html
			? escape(text)
					.replace(/\u0001/g, opts.pre ?? "")
					.replace(/\u0002/g, opts.post ?? "")
			: text;
	const include: {text: string; exact: boolean}[] = [];
	const exclude: {text: string; exact: boolean}[] = [];

	for (const word of splitSearchWords(query)) {
		const negated = word.length > 1 && word.startsWith("-");
		const term = unquote(negated ? word.slice(1) : word);
		term.text = term.text.toLowerCase();

		if (term.text) {
			(negated ? exclude : include).push(term);
		}
	}

	const results: NameFilterResult<T>[] = [];

	items.forEach((original, index) => {
		const name = opts.extract(original);
		const lower = name.toLowerCase();

		if (exclude.some((t) => (t.exact ? lower === t.text : lower.includes(t.text)))) {
			return;
		}

		if (!include.length) {
			results.push({original, string: render(name), score: 0, index});
			return;
		}

		let best: {rendered: string; score: number} | null = null;

		for (const t of include) {
			const found = t.exact
				? lower === t.text
					? {rendered: pre + name + post, score: Infinity}
					: null
				: fuzzyMatch(t.text, name, {pre, post});

			if (found && (!best || found.score > best.score)) {
				best = found;
			}
		}

		if (best) {
			results.push({original, string: render(best.rendered), score: best.score, index});
		}
	});

	// Best matches first, as the fuzzy filter had them; ties keep list order
	return results.sort((a, b) => b.score - a.score || a.index - b.index);
}
