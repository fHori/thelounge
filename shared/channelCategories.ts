// Channel categories: named, collapsible groups of channels in the sidebar,
// set per network. Stored in the channelCategories setting as JSON keyed by
// network uuid. Channels are listed by lowercased name, so a channel that is
// left and joined again goes back to its category.

export type ChannelCategory = {id: string; name: string; channels: string[]};
export type ChannelCategories = Record<string, ChannelCategory[]>;

export const channelCategoryLimits = {
	name: 64,
	perNetwork: 50,
	total: 64 * 1024,
};

function parseCategory(entry: unknown): ChannelCategory | null {
	if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
		return null;
	}

	const {id, name, channels} = entry as Record<string, unknown>;

	if (typeof id !== "string" || !id || typeof name !== "string" || !Array.isArray(channels)) {
		return null;
	}

	return {
		id,
		name: name.slice(0, channelCategoryLimits.name),
		channels: channels.filter((c): c is string => typeof c === "string" && c !== ""),
	};
}

export function parseChannelCategories(value: unknown): ChannelCategories {
	if (typeof value !== "string" || !value) {
		return {};
	}

	let parsed: unknown;

	try {
		parsed = JSON.parse(value);
	} catch {
		return {};
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {};
	}

	// No prototype, so a "__proto__" key is only a key
	const result: ChannelCategories = Object.create(null) as ChannelCategories;

	for (const [uuid, list] of Object.entries(parsed as Record<string, unknown>)) {
		if (!Array.isArray(list)) {
			continue;
		}

		const categories = list
			.map(parseCategory)
			.filter((c): c is ChannelCategory => c !== null)
			.slice(0, channelCategoryLimits.perNetwork);

		if (categories.length) {
			result[uuid] = categories;
		}
	}

	return result;
}

// Networks with no categories are dropped, and none at all saves as ""
export function serializeChannelCategories(categories: ChannelCategories): string {
	const kept: ChannelCategories = {};

	for (const [uuid, list] of Object.entries(categories)) {
		if (list.length) {
			kept[uuid] = list.map(({id, name, channels}) => ({
				id,
				name,
				channels: [...new Set(channels)],
			}));
		}
	}

	return Object.keys(kept).length ? JSON.stringify(kept) : "";
}

// The saved value with a renamed channel under its new name, in the category it
// was in. Unchanged when the channel is in none, or the result can't be saved.
export function renameInChannelCategories(
	value: unknown,
	uuid: string,
	oldName: string,
	newName: string
): string {
	const saved = typeof value === "string" ? value : "";
	const all = parseChannelCategories(saved);
	const from = oldName.toLowerCase();
	const to = newName.toLowerCase();
	const list = Object.hasOwn(all, uuid) ? all[uuid] : [];
	// A name listed twice is in the first one (see groupChannels)
	const current = list.find((c) => c.channels.includes(from));

	if (from === to || !current) {
		return saved;
	}

	all[uuid] = list.map((c) => ({
		...c,
		channels: c.channels
			// The new name may be left in a category by a channel that had it before
			.filter((name) => name !== to && (name !== from || c === current))
			.map((name) => (name === from ? to : name)),
	}));

	const renamed = serializeChannelCategories(all);
	return isValidChannelCategories(renamed) ? renamed : saved;
}

export function isValidChannelCategories(value: unknown): value is string {
	if (typeof value !== "string" || value.length > channelCategoryLimits.total) {
		return false;
	}

	if (value === "") {
		return true;
	}

	let parsed: unknown;

	try {
		parsed = JSON.parse(value);
	} catch {
		return false;
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return false;
	}

	return Object.values(parsed as Record<string, unknown>).every(
		(list) =>
			Array.isArray(list) &&
			list.length <= channelCategoryLimits.perNetwork &&
			list.every((entry) => {
				const category = parseCategory(entry);
				return (
					category !== null &&
					(entry as ChannelCategory).name.length <= channelCategoryLimits.name &&
					category.channels.length === (entry as ChannelCategory).channels.length
				);
			})
	);
}
