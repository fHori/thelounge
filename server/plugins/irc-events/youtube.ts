import Config from "../../config.js";

// YouTube watch pages are over a megabyte and their Open Graph tags sit far
// past `prefetchMaxSearchSize`, so the generic HTML preview never sees the
// title or thumbnail. Video links are previewed from oEmbed instead.

const videoIdRegex = /^[A-Za-z0-9_-]{11}$/;
const watchHosts = new Set([
	"youtube.com",
	"www.youtube.com",
	"m.youtube.com",
	"music.youtube.com",
	"youtube-nocookie.com",
	"www.youtube-nocookie.com",
]);
const pathPrefixes = ["shorts", "live", "embed", "v"];

// Watch pages send around 18 KiB of headers, past Node's 16 KiB default
export const maxHeaderSize = 64 * 1024;

// Where the inline player loads from: the no-cookie domain doesn't set
// tracking cookies until the video plays
export const embedOrigin = "https://www.youtube-nocookie.com";

export type YouTubeOEmbed = {
	title: string;
	author: string;
	thumbnail: string;
};

/** Whether the link is on a YouTube site (any page, not only videos) */
export function isYouTubeLink(link: string): boolean {
	try {
		const host = new URL(link).hostname.toLowerCase();
		return host === "youtu.be" || watchHosts.has(host);
	} catch {
		return false;
	}
}

/** The video id of a YouTube video link, or null for any other link */
export function getVideoId(link: string): string | null {
	let url: URL;

	try {
		url = new URL(link);
	} catch {
		return null;
	}

	if (url.protocol !== "https:" && url.protocol !== "http:") {
		return null;
	}

	const host = url.hostname.toLowerCase();
	const segments = url.pathname.split("/").filter(Boolean);
	let id: string | null | undefined;

	if (host === "youtu.be") {
		id = segments[0];
	} else if (watchHosts.has(host)) {
		if (segments.length === 1 && segments[0] === "watch") {
			id = url.searchParams.get("v");
		} else if (segments.length >= 2 && pathPrefixes.includes(segments[0])) {
			id = segments[1];
		}
	}

	return id && videoIdRegex.test(id) ? id : null;
}

/** Whether previews may carry the player: never when media previews are off */
export function embedAllowed() {
	return (
		Config.values.prefetch &&
		Config.values.youtubeEmbed !== false &&
		!Config.values.disableMediaPreview
	);
}

/** The player for a video; shorts get a vertical one */
export function getEmbed(videoId: string, link: string) {
	let vertical = false;

	try {
		vertical = new URL(link).pathname.startsWith("/shorts/");
	} catch {
		// getVideoId already accepted the link
	}

	return {url: `${embedOrigin}/embed/${videoId}`, vertical};
}

export function getOEmbedUrl(videoId: string) {
	const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
	return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`;
}

export function getThumbnailUrl(videoId: string) {
	return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/** Reads an oEmbed reply; null when it isn't one (removed, private or blocked video) */
export function parseOEmbed(type: string, data: Buffer): YouTubeOEmbed | null {
	if (type !== "application/json") {
		return null;
	}

	let json: unknown;

	try {
		json = JSON.parse(data.toString());
	} catch {
		return null;
	}

	if (!json || typeof json !== "object") {
		return null;
	}

	const {title, author_name, thumbnail_url} = json as Record<string, unknown>;

	if (typeof title !== "string" || !title.length) {
		return null;
	}

	return {
		title,
		author: typeof author_name === "string" ? author_name : "",
		thumbnail: typeof thumbnail_url === "string" ? thumbnail_url : "",
	};
}
