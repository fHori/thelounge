import type {ClientChan} from "../types";

export type DmSort = "recent" | "name" | "unread";

export const dmSortOptions: {value: DmSort; label: string}[] = [
	{value: "recent", label: "Recent"},
	{value: "name", label: "Name"},
	{value: "unread", label: "Unread first"},
];

const byName = (a: ClientChan, b: ClientChan) =>
	a.name.toLowerCase().localeCompare(b.name.toLowerCase());

const byRecent = (a: ClientChan, b: ClientChan) =>
	(b.lastActivity || 0) - (a.lastActivity || 0) || byName(a, b);

/** Sorts DMs in place: pinned first, then by `sort` */
export function sortDms(queries: ClientChan[], sort: string): ClientChan[] {
	return queries.sort((a, b) => {
		if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

		if (sort === "name") return byName(a, b);

		if (sort === "unread" && a.unread > 0 !== b.unread > 0) {
			return a.unread > 0 ? -1 : 1;
		}

		return byRecent(a, b);
	});
}
