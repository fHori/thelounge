import dns from "dns";
import net from "net";
import {Agent, fetch as undiciFetch} from "undici";

import Config from "../config.js";

/**
 * The site icon of an IRC network's domain (irc.libera.chat → libera.chat),
 * for themes that show networks as icons (api.networks.favicon).
 *
 * The host comes from the user, so only public addresses are fetched: the
 * check is in the connection's own DNS lookup, so a name can't resolve to a
 * public address for the check and a private one for the request.
 */

const limits = {
	html: 128 * 1024,
	image: 256 * 1024,
	redirects: 3,
	timeout: 10000,
	concurrent: 8,
	cacheMs: 24 * 60 * 60 * 1000,
	negativeCacheMs: 5 * 60 * 1000,
} as const;

/** Whether an address is loopback, private, link-local or otherwise not public. */
export function isPrivateAddress(address: string): boolean {
	if (net.isIPv4(address)) {
		const [a, b] = address.split(".").map(Number);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 198 && (b === 18 || b === 19)) ||
			a >= 224
		);
	}

	if (net.isIPv6(address)) {
		const lower = address.toLowerCase();
		const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);

		if (mapped) {
			return isPrivateAddress(mapped[1]);
		}

		return (
			lower.startsWith("::") ||
			lower === "::1" ||
			lower.startsWith("fc") ||
			lower.startsWith("fd") ||
			lower.startsWith("fe8") ||
			lower.startsWith("fe9") ||
			lower.startsWith("fea") ||
			lower.startsWith("feb") ||
			lower.startsWith("ff")
		);
	}

	return true;
}

/** Domains to try for a network host: its parent domain first, then itself. */
export function faviconDomains(host: string): string[] {
	const clean = host.trim().toLowerCase().replace(/\.$/, "");

	if (!clean || net.isIP(clean) || !/^[a-z0-9.-]+$/.test(clean) || !clean.includes(".")) {
		return [];
	}

	try {
		if (net.isIP(new URL(`https://${clean}`).hostname)) {
			return [];
		}
	} catch {
		return [];
	}

	const labels = clean.split(".");
	const parent = labels.length > 2 ? labels.slice(1).join(".") : null;
	return parent ? [parent, clean] : [clean];
}

/** The best icon link in a page's HTML, resolved against the page, if any. */
export function iconFromHtml(html: string, base: string): string | null {
	const links = html.match(/<link\b[^>]*>/gi) || [];
	let best: {url: string; score: number} | null = null;

	for (const tag of links) {
		const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1].toLowerCase() || "";
		const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];

		// mask-icon is a one-colour outline for Safari pinned tabs
		if (!href || !/\bicon\b/.test(rel) || rel.includes("mask-icon")) {
			continue;
		}

		// Bigger is better for an icon drawn at 48px
		const size = Number(/\bsizes\s*=\s*["']?(\d+)/i.exec(tag)?.[1] || 0);
		const score = (rel.includes("apple-touch-icon") ? 180 : 0) + size || 16;

		try {
			const url = new URL(href, base);

			if (
				(url.protocol === "https:" || url.protocol === "http:") &&
				(!best || score > best.score)
			) {
				best = {url: url.href, score};
			}
		} catch {
			// Not a URL
		}
	}

	return best?.url ?? null;
}

let agent: {bind: string; agent: Agent} | null = null;

function publicAgent() {
	const bind = Config.values.bind || "";

	if (agent?.bind !== bind) {
		void agent?.agent.close();
		agent = {
			bind,
			agent: new Agent({
				...(bind ? {localAddress: bind} : {}),
				connect: {
					// Every address the name resolves to must be public
					lookup(hostname, options, callback) {
						dns.lookup(hostname, {...options, all: true}, (err, addresses) => {
							if (err) {
								callback(err, "", 0);
								return;
							}

							if (
								addresses.length === 0 ||
								addresses.some((a) => isPrivateAddress(a.address))
							) {
								callback(new Error("Not a public address"), "", 0);
								return;
							}

							if ((options as {all?: boolean}).all) {
								(callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(
									null,
									addresses
								);
							} else {
								callback(null, addresses[0].address, addresses[0].family);
							}
						});
					},
				},
			}),
		};
	}

	return agent.agent;
}

async function get(url: string, limit: number, signal: AbortSignal) {
	let current = url;

	for (let hop = 0; hop <= limits.redirects; hop++) {
		const parsed = new URL(current);

		const host = parsed.hostname.replace(/^\[|\]$/g, "");

		if (
			(parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
			net.isIP(host) ||
			parsed.username ||
			parsed.password ||
			parsed.port ||
			!host.includes(".")
		) {
			return null;
		}

		const response = await undiciFetch(current, {
			redirect: "manual",
			signal,
			headers: {Accept: "text/html,image/*;q=0.9,*/*;q=0.5"},
			dispatcher: publicAgent(),
		});

		const location = response.headers.get("location");

		if (response.status >= 300 && response.status < 400 && location) {
			await response.body?.cancel();
			current = new URL(location, current).href;
			continue;
		}

		if (!response.ok || !response.body) {
			await response.body?.cancel();
			return null;
		}

		const chunks: Buffer[] = [];
		let size = 0;

		for await (const chunk of response.body) {
			size += (chunk as Buffer).length;

			if (size > limit) {
				return null;
			}

			chunks.push(Buffer.from(chunk as Buffer));
		}

		return {
			url: current,
			type: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(),
			body: Buffer.concat(chunks),
		};
	}

	return null;
}

const imageTypes = new Set([
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
	"image/svg+xml",
	"image/x-icon",
	"image/vnd.microsoft.icon",
]);

async function iconOf(domain: string, signal: AbortSignal): Promise<string | null> {
	const candidates: string[] = [];

	try {
		const page = await get(`https://${domain}/`, limits.html, signal);

		if (page && page.type === "text/html") {
			const icon = iconFromHtml(page.body.toString("utf8"), page.url);

			if (icon) {
				candidates.push(icon);
			}
		}
	} catch {
		// No page: try the usual place
	}

	candidates.push(`https://${domain}/favicon.ico`);

	for (const candidate of candidates) {
		try {
			const image = await get(candidate, limits.image, signal);

			if (image && imageTypes.has(image.type) && image.body.length > 0) {
				return `data:${image.type};base64,${image.body.toString("base64")}`;
			}
		} catch {
			// The next one
		}
	}

	return null;
}

let inFlight = 0;
const cache = new Map<string, {expires: number; result: Promise<string | null>}>();

/** The site icon for a network host as a data: URL, or null. Successful lookups are cached for a day. */
export function faviconFor(host: string): Promise<string | null> {
	const domains = faviconDomains(host);
	const key = domains.join(" ");

	if (!key) {
		return Promise.resolve(null);
	}

	const cached = cache.get(key);

	if (cached && Date.now() < cached.expires) {
		return cached.result;
	}

	if (inFlight >= limits.concurrent) {
		return Promise.resolve(null);
	}

	inFlight++;
	const signal = AbortSignal.timeout(limits.timeout);
	const result = (async () => {
		for (const domain of domains) {
			const icon = await iconOf(domain, signal);

			if (icon) {
				return icon;
			}
		}

		return null;
	})().finally(() => inFlight--);

	const entry = {expires: Date.now() + limits.cacheMs, result};
	cache.set(key, entry);
	void result.then((icon) => {
		if (!icon) {
			entry.expires = Date.now() + limits.negativeCacheMs;
		}
	});

	if (cache.size > 500) {
		cache.delete(cache.keys().next().value!);
	}

	return result;
}
