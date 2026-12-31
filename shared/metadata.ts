// IRCv3 metadata (draft/metadata-2): what the browser is told about a user or
// channel, and the checks every value goes through on the server. Values are
// set by other people on IRC, so none of them is trusted.

/** What the browser gets for a user: cleaned text, and an avatar only as a stored copy */
export type UserMetadata = {
	displayName?: string;
	pronouns?: string;
	status?: string;
	bot?: string;
	homepage?: string;
	/** #rrggbb */
	color?: string;
	/** "storage/…" path of the server's copy, never the address the user set */
	avatar?: string;
};

export type ChannelMetadata = {
	displayName?: string;
	avatar?: string;
};

export type MetadataState = {
	network: string;
	casemapping: string;
	users: Record<string, UserMetadata>;
	channels: Record<string, ChannelMetadata>;
};

/** Changes since the last update: null drops the entry */
export type MetadataUpdate = {
	network: string;
	users: Record<string, UserMetadata | null>;
	channels: Record<string, ChannelMetadata | null>;
};

// Longest text kept per key, in characters
export const VALUE_LIMITS: Record<string, number> = {
	"display-name": 64,
	pronouns: 40,
	status: 200,
	bot: 64,
	homepage: 512,
	color: 16,
	avatar: 1024,
};

/** Folds a nick or channel name with the network's CASEMAPPING, like irc-framework */
export function foldName(name: string, casemapping: string | undefined) {
	const upper = casemapping === "ascii" ? 90 : casemapping === "strict-rfc1459" ? 93 : 94;
	let result = "";

	for (let i = 0; i < name.length; i++) {
		const code = name.charCodeAt(i);
		result += code >= 65 && code <= upper ? String.fromCharCode(code + 32) : name[i];
	}

	return result;
}

// C0 and C1 controls (IRC formatting codes are among them), and the bidi
// overrides and isolates that can make one text look like another
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/** One line of plain text, or undefined when nothing is left */
export function cleanText(value: unknown, max: number): string | undefined {
	if (typeof value !== "string") {
		return undefined;
	}

	const text = value.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();

	if (!text) {
		return undefined;
	}

	const chars = Array.from(text);

	return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : text;
}

/**
 * An http(s) address with a host and no user name or password, or undefined.
 * Avatars pass `httpsOnly`.
 */
export function safeUrl(
	value: unknown,
	{httpsOnly = false, max = 1024}: {httpsOnly?: boolean; max?: number} = {}
): string | undefined {
	if (typeof value !== "string" || value.length > max || /[\s<>"]/.test(value)) {
		return undefined;
	}

	let url: URL;

	try {
		url = new URL(value);
	} catch {
		return undefined;
	}

	if (url.protocol !== "https:" && (httpsOnly || url.protocol !== "http:")) {
		return undefined;
	}

	if (!url.hostname || url.username || url.password) {
		return undefined;
	}

	return url.href;
}

/** "#RRGGBB" or "#RGB" as #rrggbb, or undefined for anything else */
export function hexColor(value: unknown): string | undefined {
	if (typeof value !== "string") {
		return undefined;
	}

	const hex = value.trim().toLowerCase();

	if (/^#[0-9a-f]{3}$/.test(hex)) {
		return "#" + [...hex.slice(1)].map((c) => c + c).join("");
	}

	return /^#[0-9a-f]{6}$/.test(hex) ? hex : undefined;
}

/** The avatar address to fetch: `{size}` filled in, https only */
export function avatarUrl(value: unknown, size = 160): string | undefined {
	if (typeof value !== "string") {
		return undefined;
	}

	return safeUrl(value.replaceAll("{size}", String(size)), {
		httpsOnly: true,
		max: VALUE_LIMITS.avatar,
	});
}

/** The text fields of a user's metadata, cleaned; the avatar is handled apart */
export function userTextFields(values: Record<string, string>): UserMetadata {
	const result: UserMetadata = {};
	const displayName = cleanText(values["display-name"], VALUE_LIMITS["display-name"]);
	const pronouns = cleanText(values.pronouns, VALUE_LIMITS.pronouns);
	const status = cleanText(values.status, VALUE_LIMITS.status);
	// Any value marks a bot, even an empty one
	const bot = "bot" in values ? (cleanText(values.bot, VALUE_LIMITS.bot) ?? "bot") : undefined;
	const homepage = safeUrl(values.homepage ?? values.url, {max: VALUE_LIMITS.homepage});
	const color = hexColor(values.color);

	if (displayName) {
		result.displayName = displayName;
	}

	if (pronouns) {
		result.pronouns = pronouns;
	}

	if (status) {
		result.status = status;
	}

	if (bot) {
		result.bot = bot;
	}

	if (homepage) {
		result.homepage = homepage;
	}

	if (color) {
		result.color = color;
	}

	return result;
}
