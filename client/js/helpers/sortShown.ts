/**
 * Puts the items that are on screen in the order of `ids`, as after a drag.
 * Items not on screen (direct messages between channels, or what a collapsed
 * network hides) keep their places.
 */
export function sortShown<T extends {id: number}>(items: T[], ids: number[]): void {
	const byId = new Map(items.map((item) => [item.id, item]));
	const shown = [...new Set(ids)].filter((id) => byId.has(id));
	const isShown = new Set(shown);
	let next = 0;

	const sorted = items.map((item) => (isShown.has(item.id) ? byId.get(shown[next++])! : item));
	items.splice(0, items.length, ...sorted);
}
