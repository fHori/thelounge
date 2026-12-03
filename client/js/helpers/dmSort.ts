import type {ClientChan} from "../types";

/** Sorts DMs in place: pinned first, then the most recent, then by name */
export function sortDms(queries: ClientChan[]): ClientChan[] {
	return queries.sort((a, b) => {
		if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

		return (
			(b.lastActivity || 0) - (a.lastActivity || 0) ||
			a.name.toLowerCase().localeCompare(b.name.toLowerCase())
		);
	});
}
