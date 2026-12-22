import log from "../log.js";
import Config from "../config.js";
import outgoingFetch from "./outgoingFetch.js";
import defaultConfig from "../../defaults/config.js";

/**
 * GIF search for the message box's GIF picker. The server asks the provider
 * (Giphy, Tenor or KLIPY) so browsers never talk to it, results are cached briefly, and
 * each user is rate limited. A picked GIF is sent as a plain link, or, when the
 * user rehosts GIFs, fetched here (from the provider's media hosts only) so the
 * browser can upload it to the user's file host.
 */

export type {Gif, GifKind, GifMedia, GifPage, GifProvider, Gifs} from "../../shared/types/gifs.js";
import {
	stickerProviderFor,
	type Gif,
	type GifKind,
	type GifPage,
	type GifProvider,
} from "../../shared/types/gifs.js";

export const gifLimits = {
	perPage: 30,
	queryLength: 100,
	searchesPerMinute: 30,
	cacheMs: 10 * 60 * 1000,
	cacheEntries: 300,
	timeoutMs: 8000,
	// Largest GIF fetched for rehosting (the upload size limit may be lower)
	fileBytes: 20 * 1024 * 1024,
};

// Where each provider serves its GIFs; nothing else is fetched for rehosting
const mediaHosts: Record<GifProvider, (host: string) => boolean> = {
	giphy: (host) => host === "giphy.com" || host.endsWith(".giphy.com"),
	tenor: (host) => host === "media.tenor.com" || host === "c.tenor.com",
	klipy: (host) => host === "static.klipy.com",
};

/** True for an https address on the media hosts of one of the given providers. */
export function isGifMediaUrl(url: string, providers: GifProvider[] = gifProviders()): boolean {
	try {
		const parsed = new URL(url);
		return (
			parsed.protocol === "https:" &&
			!parsed.username &&
			!parsed.password &&
			!parsed.port &&
			providers.some((p) => mediaHosts[p](parsed.hostname))
		);
	} catch {
		return false;
	}
}

/** Downloads a picked GIF for rehosting. Throws with a message for the user. */
export async function fetchGifFile(
	url: string,
	maxBytes: number
): Promise<{data: Buffer; type: string}> {
	if (!isGifMediaUrl(url)) {
		throw new Error("Not a GIF from this server's GIF search");
	}

	const limit = Math.min(maxBytes, gifLimits.fileBytes);
	const res = await outgoingFetch(url, {
		signal: AbortSignal.timeout(gifLimits.timeoutMs * 2),
		// A redirect could lead anywhere, the media hosts answer directly
		redirect: "error",
		headers: {Accept: "image/gif,image/webp,video/mp4"},
	});

	if (!res.ok || !res.body) {
		throw new Error(`The GIF couldn't be downloaded (HTTP ${res.status})`);
	}

	const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

	if (!["image/gif", "image/webp", "video/mp4"].includes(type)) {
		throw new Error("The GIF couldn't be downloaded (not an image)");
	}

	const tooBig = () => new Error("The GIF is over the upload size limit");

	if (Number(res.headers.get("content-length") || 0) > limit) {
		throw tooBig();
	}

	const chunks: Buffer[] = [];
	let size = 0;

	for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
		size += chunk.length;

		if (size > limit) {
			throw tooBig();
		}

		chunks.push(Buffer.from(chunk));
	}

	return {data: Buffer.concat(chunks), type};
}

const cache = new Map<string, {at: number; page: GifPage}>();
const recent = new Map<string, number[]>(); // user → search times

/**
 * Providers users can pick from: every one with a key, the configured default
 * (`provider`) first. Empty when GIFs are off.
 */
export function gifProviders(): GifProvider[] {
	const gifs = Config.values.gifs;

	if (!gifs?.enable) {
		return [];
	}

	const keys: Record<GifProvider, string | undefined> = {
		giphy: gifs.giphyKey,
		tenor: gifs.tenorKey,
		klipy: gifs.klipyKey,
	};
	const keyed = (["giphy", "tenor", "klipy"] as const).filter((p) => !!keys[p]);

	return keyed.sort((a, b) => Number(b === gifs.provider) - Number(a === gifs.provider));
}

/** The provider to use for a user's choice, or null when GIFs are off. */
export function gifProvider(wanted?: unknown): GifProvider | null {
	const providers = gifProviders();
	return providers.find((p) => p === wanted) || providers[0] || null;
}

/** Image hosts of the available providers, for the page's security policy. */
export function gifImageHosts(): string[] {
	const hosts = {
		giphy: ["https://*.giphy.com"],
		tenor: ["https://media.tenor.com", "https://c.tenor.com"],
		klipy: ["https://static.klipy.com"],
	};
	return gifProviders().flatMap((p) => hosts[p]);
}

/** Per-user limit: true when the search may go ahead. */
export function allowGifSearch(user: string, now = Date.now()): boolean {
	const times = (recent.get(user) || []).filter((t) => now - t < 60000);

	if (times.length >= gifLimits.searchesPerMinute) {
		recent.set(user, times);
		return false;
	}

	times.push(now);
	recent.set(user, times);
	return true;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

const httpsUrl = (v: unknown) => {
	const s = str(v);
	return s.startsWith("https://") ? s : "";
};

/** {webp} when the WebP version is known to be smaller than the GIF, else nothing. */
function smallerWebp(webp: unknown, webpSize: unknown, gifSize: unknown): {webp?: string} {
	const url = httpsUrl(webp);
	return url && num(webpSize) > 0 && num(webpSize) < num(gifSize) ? {webp: url} : {};
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export function parseGiphy(json: unknown): GifPage {
	const root = obj(json);
	const data = Array.isArray(root.data) ? root.data : [];
	const items: Gif[] = [];

	for (const raw of data) {
		const item = obj(raw);
		const images = obj(item.images);
		const small = obj(images.fixed_width);
		const send = obj(images.downsized).url ? obj(images.downsized) : obj(images.original);
		const preview = httpsUrl(small.url);
		const url = httpsUrl(send.url);

		if (!preview || !url) {
			continue;
		}

		items.push({
			id: str(item.id),
			title: str(item.title),
			preview: {
				url: preview,
				width: num(small.width),
				height: num(small.height),
				mp4: httpsUrl(small.mp4) || undefined,
			},
			url,
			// Only the original comes as WebP
			...smallerWebp(obj(images.original).webp, obj(images.original).webp_size, send.size),
		});
	}

	const pagination = obj(root.pagination);
	const offset = num(pagination.offset) + num(pagination.count);
	const next = offset < num(pagination.total_count) && items.length ? String(offset) : null;
	return {items, next};
}

export function parseTenor(json: unknown, kind: GifKind = "gifs"): GifPage {
	const root = obj(json);
	const results = Array.isArray(root.results) ? root.results : [];
	const items: Gif[] = [];

	for (const raw of results) {
		const item = obj(raw);
		// v2: media_formats {tinygif, gif, tinymp4}; v1: media[0] {tinygif, gif, tinymp4}
		const formats = item.media_formats
			? obj(item.media_formats)
			: obj(Array.isArray(item.media) ? item.media[0] : undefined);
		// Stickers come with transparent versions next to the plain ones
		const t = kind === "stickers" ? "_transparent" : "";
		const small = obj(formats[`tinygif${t}`]).url
			? obj(formats[`tinygif${t}`])
			: obj(formats.tinygif);
		const send = obj(formats[`gif${t}`]).url ? obj(formats[`gif${t}`]) : obj(formats.gif);
		const dims = Array.isArray(small.dims) ? small.dims : [];
		const preview = httpsUrl(small.url);
		const url = httpsUrl(send.url);

		if (!preview || !url) {
			continue;
		}

		items.push({
			id: str(item.id),
			title: str(item.content_description) || str(item.title),
			preview: {
				url: preview,
				width: num(dims[0]),
				height: num(dims[1]),
				mp4: httpsUrl(obj(formats.tinymp4).url) || undefined,
			},
			url,
		});
	}

	const next = str(root.next);
	return {items, next: next && next !== "0" && items.length ? next : null};
}

export function parseKlipy(json: unknown): GifPage {
	const root = obj(obj(json).data);
	const data = Array.isArray(root.data) ? root.data : [];
	const items: Gif[] = [];

	for (const raw of data) {
		const item = obj(raw);

		// Ads (only on keys with ads switched on) aren't shown
		if (item.type === "ad") {
			continue;
		}

		const file = obj(item.file);
		const small = obj(obj(file.sm).gif).url ? obj(file.sm) : obj(file.xs);
		const send = obj(obj(file.md).gif).url ? obj(file.md) : obj(file.hd);
		const preview = httpsUrl(obj(small.gif).url);
		const url = httpsUrl(obj(send.gif).url);
		// The larger size is often the smaller WebP file
		const [webp] = [obj(obj(file.md).webp), obj(obj(file.hd).webp)]
			.filter((w) => num(w.size) > 0)
			.sort((a, b) => num(a.size) - num(b.size))
			.concat({});

		if (!preview || !url) {
			continue;
		}

		items.push({
			id: typeof item.id === "number" ? String(item.id) : str(item.id),
			title: str(item.title),
			preview: {
				url: preview,
				width: num(obj(small.gif).width),
				height: num(obj(small.gif).height),
				mp4: httpsUrl(obj(small.mp4).url) || undefined,
			},
			url,
			...smallerWebp(webp.url, webp.size, obj(send.gif).size),
		});
	}

	const next = root.has_next === true && items.length ? String(num(root.current_page) + 1) : null;
	return {items, next};
}

function tenorFilter(rating: string) {
	return {g: "high", pg: "medium", "pg-13": "low", r: "off"}[rating] || "low";
}

function requestUrl(
	provider: GifProvider,
	query: string,
	pos: string | null,
	kind: GifKind = "gifs"
): string {
	const gifs = Config.values.gifs;
	const params = new URLSearchParams();

	if (provider === "giphy") {
		params.set("api_key", gifs.giphyKey);
		params.set("limit", String(gifLimits.perPage));
		params.set("rating", gifs.rating || "pg-13");

		if (pos) {
			params.set("offset", pos);
		}

		if (query) {
			params.set("q", query);
			return `https://api.giphy.com/v1/${kind}/search?${params.toString()}`;
		}

		return `https://api.giphy.com/v1/${kind}/trending?${params.toString()}`;
	}

	if (provider === "klipy") {
		params.set("per_page", String(gifLimits.perPage));
		params.set("content_filter", tenorFilter(gifs.rating));

		if (pos) {
			params.set("page", pos);
		}

		const base = `https://api.klipy.com/api/v1/${encodeURIComponent(gifs.klipyKey || "")}/${kind}`;

		if (query) {
			params.set("q", query);
			return `${base}/search?${params.toString()}`;
		}

		return `${base}/trending?${params.toString()}`;
	}

	// Tenor: keys from Google Cloud ("AIza…") use v2, older Tenor keys v1
	const v2 = gifs.tenorKey.startsWith("AIza");
	params.set("key", gifs.tenorKey);
	params.set("limit", String(gifLimits.perPage));
	params.set("contentfilter", tenorFilter(gifs.rating));

	if (v2) {
		params.set("client_key", "thelounge");
		params.set(
			"media_filter",
			kind === "stickers" ? "tinygif_transparent,gif_transparent" : "tinygif,gif,tinymp4"
		);
	} else {
		// Has the transparent versions too, for stickers
		params.set("media_filter", "minimal");
	}

	if (kind === "stickers") {
		params.set("searchfilter", "sticker");
	}

	if (pos) {
		params.set("pos", pos);
	}

	const base = v2 ? "https://tenor.googleapis.com/v2" : "https://g.tenor.com/v1";

	if (query) {
		params.set("q", query);
		return `${base}/search?${params.toString()}`;
	}

	return `${base}/${v2 ? "featured" : "trending"}?${params.toString()}`;
}

/** Search (or trending, for an empty query). Throws on provider errors. */
export async function searchGifs(
	query: string,
	pos: string | null = null,
	wanted?: unknown,
	kind: GifKind = "gifs"
): Promise<GifPage> {
	const provider =
		kind === "stickers"
			? stickerProviderFor(gifProviders(), gifProvider(wanted))
			: gifProvider(wanted);

	if (!provider) {
		return {items: [], next: null};
	}

	const q = query.trim().slice(0, gifLimits.queryLength);
	const key = `${provider}\n${kind}\n${q.toLowerCase()}\n${pos || ""}`;
	const hit = cache.get(key);

	if (hit && Date.now() - hit.at < gifLimits.cacheMs) {
		return hit.page;
	}

	const res = await outgoingFetch(requestUrl(provider, q, pos, kind), {
		signal: AbortSignal.timeout(gifLimits.timeoutMs),
		headers: {Accept: "application/json"},
	});

	if (!res.ok) {
		log.warn(`GIFs: ${provider} answered HTTP ${res.status}`);

		// The built-in KLIPY key is a shared test key with low limits
		if (
			provider === "klipy" &&
			res.status === 429 &&
			Config.values.gifs.klipyKey === defaultConfig.gifs.klipyKey
		) {
			log.warn(
				"GIFs: KLIPY's built-in test key is over its limit. Set your own gifs.klipyKey (partner.klipy.com) for higher limits."
			);
		}

		throw new Error(`HTTP ${res.status}`);
	}

	const json: unknown = await res.json();
	const page =
		provider === "giphy"
			? parseGiphy(json)
			: provider === "klipy"
				? parseKlipy(json)
				: parseTenor(json, kind);

	// A video preview would lose a sticker's transparent background
	if (kind === "stickers") {
		page.items.forEach((item) => delete item.preview.mp4);
	}

	if (cache.size >= gifLimits.cacheEntries) {
		const oldest = cache.keys().next().value;

		if (oldest !== undefined) {
			cache.delete(oldest);
		}
	}

	cache.set(key, {at: Date.now(), page});
	return page;
}

/** For tests */
export function resetGifs() {
	cache.clear();
	recent.clear();
}
