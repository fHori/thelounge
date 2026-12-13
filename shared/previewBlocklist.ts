// Link previews to skip: links to some domains, links sent by some nicks, and
// links in some channels. The admin's list (`prefetchBlocklist` in config.js),
// the user's own (two synced settings) and each network's (saved with the
// network) all apply.

export const previewBlockSettings = {
	domains: "previewBlockDomains",
	nicks: "previewBlockNicks",
} as const;

// Longest saved value of either setting, it is sent to every client of the user
export const previewBlockMaxLength = 4096;

export type PreviewBlocklist = {domains: string[]; nicks: string[]};

// The network fields that hold its lists, as the edit form names them
export const networkPreviewBlockFields = {
	channels: "previewBlockChannels",
	domains: "previewBlockDomains",
	nicks: "previewBlockNicks",
} as const;

export type PreviewBlockMatcher = {
	url(link: string): boolean;
	nick(nick: string | undefined): boolean;
	channel(name: string | undefined): boolean;
	readonly empty: boolean;
};

/** Entries from a comma, space or newline separated string, or an array of strings */
export function parseBlockEntries(value: unknown): string[] {
	const items = Array.isArray(value)
		? value.filter((v): v is string => typeof v === "string")
		: typeof value === "string"
			? value.split(/[\s,]+/)
			: [];

	return items.map((item) => item.trim()).filter(Boolean);
}

/**
 * The host an entry names, lower case and in the ASCII form a URL's host has:
 * "*.example.com", ".example.com", "https://example.com/path" and
 * "example.com." all mean example.com and its subdomains, and "bücher.de"
 * means xn--bcher-kva.de. An IPv6 address may be written with or without
 * brackets, and with a port only in brackets: "[::1]:8080" is ::1.
 */
export function normalizeDomain(entry: string): string {
	let host = entry.trim().toLowerCase();

	host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
	host = host.replace(/[/?#].*$/, "");
	host = host.replace(/^.*@/, "");

	const bracketed = /^\[([^\]]*)\](?::\d*)?$/.exec(host);

	// A bare IPv6 address has two colons or more, and so no port
	if (bracketed || (host.match(/:/g) || []).length >= 2) {
		return ipv6(bracketed ? bracketed[1] : host);
	}

	host = host.replace(/:\d+$/, "");
	host = host.replace(/^(\*\.|\.)+/, "");
	host = host.replace(/\.+$/, "");

	return asciiHost(host);
}

// The host as a URL has it: punycode, and IPv4 in its usual form. The URL
// parser does this in Node and in browsers alike.
function asciiHost(host: string): string {
	if (!host) {
		return host;
	}

	try {
		return new URL(`http://${host}/`).hostname || host;
	} catch {
		return host;
	}
}

// An IPv6 address in the short form a URL has, without brackets
function ipv6(address: string): string {
	if (!address) {
		return address;
	}

	try {
		return new URL(`http://[${address}]/`).hostname.slice(1, -1);
	} catch {
		return address;
	}
}

const ipv4Regex = /^\d+\.\d+\.\d+\.\d+$/;

// IP addresses name one host, they have no subdomains
function isIpAddress(host: string): boolean {
	return host.includes(":") || ipv4Regex.test(host);
}

// rfc1459 case mapping, which most IRC servers use: []\~ are the capitals of {}|^
function ircLower(text: string): string {
	return text
		.toLowerCase()
		.replace(/[[\]\\~]/g, (c) => ({"[": "{", "]": "}", "\\": "|", "~": "^"})[c] as string);
}

function nickPattern(entry: string): RegExp | string {
	const lower = ircLower(entry);

	if (!/[*?]/.test(lower)) {
		return lower;
	}

	const source = lower
		.split("")
		.map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
		.join("");

	return new RegExp(`^${source}$`);
}

function hostOf(link: string): string | null {
	try {
		const host = new URL(link).hostname;

		return host.startsWith("[") ? host.slice(1, -1) : normalizeDomain(host);
	} catch {
		return null;
	}
}

export function compilePreviewBlocklist(
	...lists: {domains?: unknown; nicks?: unknown; channels?: unknown}[]
): PreviewBlockMatcher {
	const domains = new Set<string>();
	const nickNames = new Set<string>();
	const nickRegexes: RegExp[] = [];
	const chanNames = new Set<string>();
	const chanRegexes: RegExp[] = [];

	for (const list of lists) {
		for (const entry of parseBlockEntries(list.domains)) {
			const domain = normalizeDomain(entry);

			if (domain) {
				domains.add(domain);
			}
		}

		for (const entry of parseBlockEntries(list.nicks)) {
			const pattern = nickPattern(entry);

			if (typeof pattern === "string") {
				nickNames.add(pattern);
			} else {
				nickRegexes.push(pattern);
			}
		}

		for (const entry of parseBlockEntries(list.channels)) {
			const pattern = nickPattern(entry);

			if (typeof pattern === "string") {
				chanNames.add(pattern);
			} else {
				chanRegexes.push(pattern);
			}
		}
	}

	return {
		empty:
			!domains.size &&
			!nickNames.size &&
			!nickRegexes.length &&
			!chanNames.size &&
			!chanRegexes.length,
		url(link) {
			if (!domains.size) {
				return false;
			}

			const host = hostOf(link);

			if (!host) {
				return false;
			}

			if (isIpAddress(host)) {
				return domains.has(host);
			}

			// The host itself or any domain it is under
			for (let at = 0; at !== -1; at = host.indexOf(".", at + 1)) {
				if (domains.has(at === 0 ? host : host.slice(at + 1))) {
					return true;
				}
			}

			return false;
		},
		nick(nick) {
			if (!nick) {
				return false;
			}

			const lower = ircLower(nick);
			return nickNames.has(lower) || nickRegexes.some((rx) => rx.test(lower));
		},
		channel(name) {
			if (!name) {
				return false;
			}

			const lower = ircLower(name);
			return chanNames.has(lower) || chanRegexes.some((rx) => rx.test(lower));
		},
	};
}

export type NickMatcher = (nick: string | undefined) => boolean;

/** Nick matching as the blocklists do it, for any list of nicks; null when the list is empty */
export function compileNickMatcher(value: unknown): NickMatcher | null {
	const matcher = compilePreviewBlocklist({nicks: value});
	return matcher.empty ? null : (nick) => matcher.nick(nick);
}
