// GIF picker (see server/plugins/gifs.ts)

export type GifProvider = "giphy" | "tenor" | "klipy";

// What a search is for: GIFs, or stickers (transparent, from providers that have them)
export type GifKind = "gifs" | "stickers";

// Providers with stickers (all of them so far), in the order a fallback is picked
export const stickerProviders: readonly GifProvider[] = ["klipy", "giphy", "tenor"];

/** The provider for stickers: the user's GIF provider if it has them, else another one offered. */
export function stickerProviderFor(
	offered: readonly GifProvider[],
	gifProvider: GifProvider | null
): GifProvider | null {
	if (gifProvider && stickerProviders.includes(gifProvider) && offered.includes(gifProvider)) {
		return gifProvider;
	}

	return stickerProviders.find((p) => offered.includes(p)) || null;
}

// Providers with a WebP version of what gets sent (Tenor only has GIFs)
export const compressedGifProviders: readonly GifProvider[] = ["giphy", "klipy"];

/** The address to send for a picked GIF: the smaller WebP version if wanted and there is one. */
export function gifLink(gif: Gif, compress: boolean): string {
	// Favorites come from the browser's storage, so this is checked here too
	return compress && typeof gif.webp === "string" && gif.webp.startsWith("https://")
		? gif.webp
		: gif.url;
}

// As each provider writes its name
export const gifProviderNames: Record<GifProvider, string> = {
	giphy: "GIPHY",
	tenor: "Tenor",
	klipy: "KLIPY",
};

export type Gifs = {
	enable: boolean;
	provider: GifProvider;
	giphyKey: string;
	tenorKey: string;
	klipyKey?: string;
	// Giphy: g, pg, pg-13, r. Tenor and KLIPY: mapped to their content filter.
	rating: string;
};

export type GifMedia = {url: string; width: number; height: number; mp4?: string};

export type Gif = {
	id: string;
	title: string;
	preview: GifMedia; // small, for the picker
	url: string; // what gets sent
	webp?: string; // sent instead with "Compress GIFs" on; only set when smaller
};

export type GifPage = {items: Gif[]; next: string | null};
