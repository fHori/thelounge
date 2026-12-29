import {computed, reactive} from "vue";
import {store} from "./store";
import {hasUserAvatars, metadataOn, userAvatar} from "./metadata";
import {selectedTheme} from "./themeOptions";

/**
 * Profile pictures. Packages say which pictures they have (api.avatars), by
 * network and nick. People without one there get the avatar they set on IRC
 * (metadata.ts), if any. Core shows them before names in messages and the user
 * list. A theme that draws avatars its own way sets "drawsAvatars": then core
 * draws none and gives names, private-message rows and their headers the
 * picture as `--tl-avatar`, or else initials as `--tl-initials`.
 */

export type AvatarEntry = {network: string; nick: string; url: string | null};

const maxPerSource = 20000;
const keyOf = (network: string, nick: string) => `${network}\n${nick.toLowerCase()}`;

// Pictures by package, then by network and nick
const sources = reactive(new Map<string, Map<string, string>>());
// Networks with a picture for someone
const networksWithPictures = reactive(new Set<string>());
const sourceNames = computed(() => [...sources.keys()].sort());

/** Whether pictures can come from anywhere, so the setting is worth showing. */
export const hasAvatarSources = computed(() => sources.size > 0 || metadataOn());

/**
 * The absolute address of a picture this Lounge serves: a package's own files
 * or routes, or the storage folder. Anything else is refused, so a picture
 * can't make browsers contact other sites.
 */
export function usableAvatarUrl(url: unknown): string | null {
	if (typeof url !== "string" || url.length > 2048) {
		return null;
	}

	try {
		const base = new URL(".", document.baseURI);
		const parsed = new URL(url, base);
		const path = parsed.pathname.startsWith(base.pathname)
			? parsed.pathname.slice(base.pathname.length)
			: "";

		return parsed.origin === base.origin && /^(packages|storage)\/./.test(path)
			? parsed.href
			: null;
	} catch {
		return null;
	}
}

export function setAvatars(source: string, entries: readonly AvatarEntry[]) {
	if (!Array.isArray(entries)) {
		return;
	}

	if (!sources.has(source)) {
		sources.set(source, new Map());
	}

	const mine = sources.get(source)!;

	for (const entry of entries as unknown[]) {
		const {network, nick, url} = (entry ?? {}) as Partial<AvatarEntry>;

		if (typeof network !== "string" || typeof nick !== "string" || !nick) {
			continue;
		}

		const key = keyOf(network, nick);
		const usable = usableAvatarUrl(url);

		if (!usable) {
			mine.delete(key);
		} else if (mine.has(key) || mine.size < maxPerSource) {
			mine.set(key, usable);
			networksWithPictures.add(network);
		}
	}
}

export function clearAvatars(source: string) {
	sources.get(source)?.clear();
}

// People whose picture a package is looking up, with how many lookups run
const lookups = reactive(new Map<string, number>());
// A lookup that never ends stops counting after this
const lookupTimeout = 10 * 1000;

/** A package is looking up someone's picture, until `done` settles. */
export function setAvatarLookup(network: string, nick: string, done: unknown) {
	if (typeof network !== "string" || typeof nick !== "string" || !nick) {
		return;
	}

	const key = keyOf(network, nick);
	let ended = false;
	let timer: ReturnType<typeof setTimeout> | undefined = undefined;
	lookups.set(key, (lookups.get(key) ?? 0) + 1);

	const end = () => {
		if (ended) {
			return;
		}

		ended = true;
		clearTimeout(timer);
		const left = (lookups.get(key) ?? 1) - 1;

		if (left > 0) {
			lookups.set(key, left);
		} else {
			lookups.delete(key);
		}
	};

	timer = setTimeout(end, lookupTimeout);
	Promise.resolve(done).then(end, end);
}

/** Whether someone without a picture may still get one from a running lookup. */
export const avatarLookupRuns = (network: string, nick: string) =>
	store.state.settings.showAvatars &&
	lookups.has(keyOf(network, nick)) &&
	!avatarUrl(network, nick);

/** Someone's picture, or null: none known, or the user turned pictures off. */
export function avatarUrl(network: string | undefined, nick: string | undefined): string | null {
	if (!network || !nick || !store.state.settings.showAvatars) {
		return null;
	}

	const key = keyOf(network, nick);

	for (const name of sourceNames.value) {
		const url = sources.get(name)?.get(key);

		if (url) {
			return url;
		}
	}

	return usableAvatarUrl(userAvatar(network, nick));
}

const themeDraws = computed(() => selectedTheme(store)?.drawsAvatars === true);

/** The picture core itself draws before a name, unless the theme draws them. */
export function coreAvatarUrl(network: string | undefined, nick: string | undefined) {
	return themeDraws.value ? null : avatarUrl(network, nick);
}

/** Whether to keep room for a picture, so names with and without one line up. */
export const roomForAvatar = (network: string | undefined) =>
	Boolean(network && store.state.settings.showAvatars && !themeDraws.value) &&
	(networksWithPictures.has(network!) || hasUserAvatars(network!));

/** "BlueMoon" → "BM", "sable" → "S" */
export function initialsFor(nick: string): string {
	const words = nick
		.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2") // camelCase → camel Case
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
	const letters = words.map((word) => [...word][0]).join("");
	return [...(letters || nick)].slice(0, 2).join("").toUpperCase();
}

const cssString = (value: string) =>
	`"${value.replace(/["\\\n\r]/g, (c) => "\\" + c.charCodeAt(0).toString(16) + " ")}"`;

/** The variables a theme that draws avatars gets on an element about `nick`. */
export function avatarStyle(
	network: string | undefined,
	nick: string | undefined
): Record<string, string> | undefined {
	if (!nick || !themeDraws.value) {
		return undefined;
	}

	const url = avatarUrl(network, nick);
	return url
		? {"--tl-avatar": `url(${cssString(url)})`, "--tl-initials": '""'}
		: {"--tl-initials": cssString(initialsFor(nick))};
}
