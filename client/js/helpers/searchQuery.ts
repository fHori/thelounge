// The search box shows filters as chips, but the query sent to the server
// stays plain text ("from:nick has:link datebefore:… words"), which the
// server's storage parses the same way: the first of each filter counts, a
// later one is just a search word. Quotes and a leading minus mean the same
// on both sides too: see shared/searchTerms.ts.

import {splitSearchWords} from "../../../shared/searchTerms";

export type SearchFilterKey = "from" | "has" | "before" | "after" | "on";

export type SearchFilter = {key: SearchFilterKey; value: string};

// What each chip key is called in the query text
const queryKeys: Record<SearchFilterKey, string> = {
	from: "from",
	has: "has",
	before: "datebefore",
	after: "dateafter",
	on: "on",
};

export const filterKeys = Object.keys(queryKeys) as SearchFilterKey[];

export const dateKeys: SearchFilterKey[] = ["before", "after", "on"];

// What has: can look for
export const hasValues = ["link"];

// A day, as typed or as sent ("2026-11-01T00:00:00+01:00", and for on: the
// next day's start after a slash)
const datePattern = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?(\/[\dT:.Z+-]+)?$/;

/** The filter a word sets, if it's one; "before:" and "datebefore:" both work */
export function filterFromWord(word: string): SearchFilter | null {
	const match = /^(from|has|before|after|on|datebefore|dateafter):(.+)$/i.exec(word);

	if (!match) {
		return null;
	}

	const key = match[1].toLowerCase().replace(/^date/, "") as SearchFilterKey;
	const value = match[2];

	if (key === "has") {
		return hasValues.includes(value.toLowerCase()) ? {key, value: value.toLowerCase()} : null;
	}

	if (dateKeys.includes(key)) {
		// The chip shows the day; the time and offset are added when sending
		const date = datePattern.exec(value);

		if (!date) {
			return null;
		}

		const [y, m, d] = date[1].split("-").map(Number);
		const parsed = new Date(y, m - 1, d);
		const valid =
			parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d;

		return valid ? {key, value: date[1]} : null;
	}

	// from: is always that nick; from:"nick" is the same, once closed
	if (key === "from" && value.startsWith('"')) {
		const nick = /^"([^"\s]+)"$/.exec(value);
		return nick ? {key, value: nick[1]} : null;
	}

	return {key, value};
}

export function parseSearch(query: string): {filters: SearchFilter[]; text: string} {
	const filters: SearchFilter[] = [];
	const words: string[] = [];

	for (const word of splitSearchWords(query)) {
		const filter = filterFromWord(word);

		if (filter && !filters.some((f) => f.key === filter.key)) {
			filters.push(filter);
		} else if (word) {
			words.push(word);
		}
	}

	return {filters, text: words.join(" ")};
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "+01:00" for where the browser is, on that day (summer time included) */
export function utcOffset(day: string | Date): string {
	const date = typeof day === "string" ? dayStart(day) : day;
	const minutes = -date.getTimezoneOffset();
	const sign = minutes < 0 ? "-" : "+";
	const abs = Math.abs(minutes);
	return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// A day's first moment in local time. Where the clocks go forward at
// midnight there is no 00:00, and the day starts at 01:00.
function dayStart(day: string): Date {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y, m - 1, d);
}

// Dates go out as the day's local start, so a day means the searcher's day
const startOf = (day: string) => {
	const start = dayStart(day);
	const time = `${pad(start.getHours())}:${pad(start.getMinutes())}:00`;
	return `${day}T${time}${utcOffset(start)}`;
};

// The day after `day`, YYYY-MM-DD
const nextDay = (day: string) => {
	const [y, m, d] = day.split("-").map(Number);
	return formatDay(new Date(y, m - 1, d + 1));
};

const queryValue = (filter: SearchFilter) => {
	if (filter.key === "on") {
		// Up to the next day's start: a day the clocks change isn't 24 hours
		return `${startOf(filter.value)}/${startOf(nextDay(filter.value))}`;
	}

	return dateKeys.includes(filter.key) ? startOf(filter.value) : filter.value;
};

export function serializeSearch(filters: SearchFilter[], text: string): string {
	return [...filters.map((f) => `${queryKeys[f.key]}:${queryValue(f)}`), text.trim()]
		.filter(Boolean)
		.join(" ");
}

/** YYYY-MM-DD in local time */
export function formatDay(d: Date): string {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD for a day this many days ago, in local time */
export function daysAgo(days: number, now = new Date()): string {
	return formatDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
}
