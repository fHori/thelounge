import {reactive, ref} from "vue";
import socket from "./socket";
import storage from "./localStorage";
import {store} from "./store";
import type {ClientChan, ClientNetwork} from "./types";
import {ChanType} from "../../shared/types/chan";
import {
	type ChannelCategories,
	type ChannelCategory,
	channelCategoryLimits,
	parseChannelCategories,
	renameInChannelCategories,
	serializeChannelCategories,
} from "../../shared/channelCategories";

export type CategoryGroup = {category: ChannelCategory; channels: ClientChan[]};

const collapsedKey = "thelounge.categories.collapsed";

function loadCollapsed(): string[] {
	try {
		const saved: unknown = JSON.parse(storage.get(collapsedKey) ?? "[]");
		return Array.isArray(saved)
			? saved.filter((id): id is string => typeof id === "string")
			: [];
	} catch {
		return [];
	}
}

// Collapsed categories are kept per device, like collapsed networks
export const collapsedCategories = reactive(new Set<string>(loadCollapsed()));

// The category whose name is being edited in the sidebar
export const editingCategory = ref<string | null>(null);

export function setCategoryCollapsed(id: string, collapsed: boolean) {
	if (collapsed) {
		collapsedCategories.add(id);
	} else {
		collapsedCategories.delete(id);
	}

	storage.set(collapsedKey, JSON.stringify([...collapsedCategories]));
}

export function categoriesEnabled(): boolean {
	return store.state.settings.channelCategoriesEnabled === true;
}

function allCategories(): ChannelCategories {
	return parseChannelCategories(store.state.settings.channelCategories);
}

export function networkCategories(uuid: string): ChannelCategory[] {
	return allCategories()[uuid] ?? [];
}

function updateNetworkCategories(
	uuid: string,
	change: (list: ChannelCategory[]) => ChannelCategory[]
) {
	const all = allCategories();
	all[uuid] = change(all[uuid] ?? []);

	// Networks removed since don't keep their categories
	const known = new Set(store.state.networks.map((n) => n.uuid));

	for (const id of Object.keys(all)) {
		if (!known.has(id)) {
			delete all[id];
		}
	}

	void store.dispatch("settings/update", {
		name: "channelCategories",
		value: serializeChannelCategories(all),
		sync: true,
	});
}

const key = (name: string) => name.toLowerCase();

export function canCreateCategory(uuid: string): boolean {
	return networkCategories(uuid).length < channelCategoryLimits.perNetwork;
}

export function createCategory(network: ClientNetwork) {
	if (!canCreateCategory(network.uuid)) {
		return;
	}

	const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

	updateNetworkCategories(network.uuid, (list) => [
		...list,
		{id, name: "New category", channels: []},
	]);

	// A collapsed network would hide the new heading
	network.isCollapsed = false;
	editingCategory.value = id;
}

export function renameCategory(uuid: string, id: string, name: string) {
	name = name.trim().slice(0, channelCategoryLimits.name);

	if (!name) {
		return;
	}

	updateNetworkCategories(uuid, (list) => list.map((c) => (c.id === id ? {...c, name} : c)));
}

// Its channels go back to the top of the network
export function deleteCategory(uuid: string, id: string) {
	updateNetworkCategories(uuid, (list) => list.filter((c) => c.id !== id));
	setCategoryCollapsed(id, false);
}

// ids: the categories that were on screen, in their new order. Others, left
// out while their network is collapsed, keep their places.
export function sortCategories(uuid: string, ids: string[]) {
	updateNetworkCategories(uuid, (list) => {
		const moved = ids
			.map((id) => list.find((c) => c.id === id))
			.filter((c): c is ChannelCategory => !!c);
		let next = 0;

		return list.map((c) => (ids.includes(c.id) ? (moved[next++] ?? c) : c));
	});
}

export function categoryOf(uuid: string, channel: ClientChan): ChannelCategory | undefined {
	const name = key(channel.name);
	return networkCategories(uuid).find((c) => c.channels.includes(name));
}

// A channel the server renamed stays in its category. The server does the same
// to its copy; this is for settings kept only in this browser (public mode, or
// settings sync turned off).
export function renameChannelInCategories(uuid: string, oldName: string, newName: string) {
	void store.dispatch("settings/update", {
		name: "channelCategories",
		value: renameInChannelCategories(
			store.state.settings.channelCategories,
			uuid,
			oldName,
			newName
		),
		sync: true,
	});
}

export function moveChannelToCategory(
	network: ClientNetwork,
	channel: ClientChan,
	categoryId: string | null
) {
	const name = key(channel.name);

	updateNetworkCategories(network.uuid, (list) =>
		list.map((c) => {
			const channels = c.channels.filter((n) => n !== name);

			if (c.id === categoryId) {
				channels.push(name);
			}

			return {...c, channels};
		})
	);
}

// Channels of a network in sidebar order: those without a category first,
// then each category's. Lobby and direct messages are not part of it.
export function groupChannels(network: ClientNetwork, categories: ChannelCategory[]) {
	const listed = new Map<string, ChannelCategory>();

	for (const category of categories) {
		for (const name of category.channels) {
			if (!listed.has(name)) {
				listed.set(name, category);
			}
		}
	}

	const uncategorized: ClientChan[] = [];
	const byId = new Map<string, ClientChan[]>(categories.map((c) => [c.id, []]));

	for (const channel of network.channels) {
		if (channel.type === ChanType.LOBBY || channel.type === ChanType.QUERY) {
			continue;
		}

		const category = listed.get(key(channel.name));

		if (category) {
			byId.get(category.id)!.push(channel);
		} else {
			uncategorized.push(channel);
		}
	}

	const groups: CategoryGroup[] = categories.map((category) => ({
		category,
		channels: byId.get(category.id)!,
	}));

	return {uncategorized, groups};
}

// A channel dropped into a collapsed category would vanish from the sidebar, so
// the category opens. Moving one within its category leaves it collapsed.
export function openAfterDrop(from: string, to: string) {
	if (to !== from && collapsedCategories.has(to)) {
		setCategoryCollapsed(to, false);
	}
}

// After a drag: each list's channel ids in their new order, keyed by category
// id ("" for no category). Saves which category each channel is in and the
// network's channel order, so the order survives with categories off too.
export function applyDrop(network: ClientNetwork, lists: Map<string, number[]>) {
	const categories = networkCategories(network.uuid);
	const byId = new Map(network.channels.map((c) => [c.id, c]));
	const names = (ids: number[]) =>
		ids.map((id) => byId.get(id)).filter((c): c is ClientChan => !!c);

	const moved = new Map<string, string[]>();

	for (const [categoryId, ids] of lists) {
		if (categoryId) {
			moved.set(
				categoryId,
				names(ids).map((c) => key(c.name))
			);
		}
	}

	const touched = new Set(
		[...lists.values()].flatMap((ids) => names(ids).map((c) => key(c.name)))
	);

	updateNetworkCategories(network.uuid, (list) =>
		list.map((c) => {
			// Names this drop doesn't place keep their spot, like channels not joined now
			const kept = c.channels.filter((n) => !touched.has(n));
			return {...c, channels: [...(moved.get(c.id) ?? []), ...kept]};
		})
	);

	// New order: lobby, the lists top to bottom, then everything else as it was
	const order: number[] = [];
	const ordered = (ids: number[]) => ids.forEach((id) => order.includes(id) || order.push(id));

	ordered(network.channels.filter((c) => c.type === ChanType.LOBBY).map((c) => c.id));

	const {uncategorized, groups} = groupChannels(network, categories);
	ordered(lists.get("") ?? uncategorized.map((c) => c.id));

	for (const group of groups) {
		ordered(lists.get(group.category.id) ?? group.channels.map((c) => c.id));
	}

	ordered(network.channels.map((c) => c.id));

	network.channels.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

	socket.emit("sort:channels", {
		network: network.uuid,
		order: network.channels.map((c) => c.id),
	});
}

// What a collapsed category still lists
export function shownWhenCollapsed(channel: ClientChan, networkCollapsed: boolean): boolean {
	return (
		store.state.activeChannel?.channel === channel ||
		channel.highlight > 0 ||
		(channel.unread > 0 && !networkCollapsed && !channel.muted)
	);
}

// A network's channels in the order the sidebar lists them, without those a
// collapsed category hides. For moving through channels from the keyboard.
export function sidebarChannels(network: ClientNetwork): ClientChan[] {
	const categories = categoriesEnabled() ? networkCategories(network.uuid) : [];

	if (!categories.length) {
		return network.channels;
	}

	const {uncategorized, groups} = groupChannels(network, categories);
	const grouped = new Set([...uncategorized, ...groups.flatMap((g) => g.channels)]);

	return [
		...network.channels.filter((c) => c.type === ChanType.LOBBY),
		...uncategorized,
		...groups.flatMap((g) =>
			collapsedCategories.has(g.category.id)
				? g.channels.filter((c) => shownWhenCollapsed(c, network.isCollapsed))
				: g.channels
		),
		...network.channels.filter((c) => c.type !== ChanType.LOBBY && !grouped.has(c)),
	];
}
