// Link previews to skip: links to some domains, and links sent by some nicks.
// The admin's list (`prefetchBlocklist` in config.js) and the user's own
// (two synced settings) both apply.

export const previewBlockSettings = {
	domains: "previewBlockDomains",
	nicks: "previewBlockNicks",
} as const;

// Longest saved value of either setting, it is sent to every client of the user
export const previewBlockMaxLength = 4096;

export type PreviewBlocklist = {domains: string[]; nicks: string[]};

export type PreviewBlockMatcher = {
	url(link: string): boolean;
	nick(nick: string | undefined): boolean;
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
 * The host an entry names, lower case: "*.example.com", ".example.com",
 * "https://example.com/path" and "example.com." all mean example.com and its
 * subdomains.
 */
export function normalizeDomain(entry: string): string {
	let host = entry.trim().toLowerCase();

	host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
	host = host.replace(/[/?#].*$/, "");
	host = host.replace(/^.*@/, "");
	host = host.replace(/:\d+$/, "");
	host = host.replace(/^(\*\.|\.)+/, "");
	host = host.replace(/\.+$/, "");

	return host;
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
		return normalizeDomain(new URL(link).hostname.replace(/^\[|\]$/g, ""));
	} catch {
		return null;
	}
}

export function compilePreviewBlocklist(
	...lists: {domains?: unknown; nicks?: unknown}[]
): PreviewBlockMatcher {
	const domains = new Set<string>();
	const nickNames = new Set<string>();
	const nickRegexes: RegExp[] = [];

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
	}

	return {
		empty: !domains.size && !nickNames.size && !nickRegexes.length,
		url(link) {
			if (!domains.size) {
				return false;
			}

			const host = hostOf(link);

			if (!host) {
				return false;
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
	};
}
