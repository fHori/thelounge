// GIF picker (see server/plugins/gifs.ts)

export type GifProvider = "giphy" | "tenor" | "klipy";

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
};

export type GifPage = {items: Gif[]; next: string | null};
