import {URL} from "url";
import mime from "mime";

import log from "../../log.js";
import Config from "../../config.js";
import {findLinksWithSchema} from "../../../shared/linkify.js";
import {linksToPreview} from "../../../shared/quoteReply.js";
import {cleanIrcMessage} from "../../../shared/irc.js";
import {clampPreviewsPerMessage} from "../../../shared/settings.js";
import {
	compilePreviewBlocklist,
	previewBlockSettings,
	PreviewBlockMatcher,
} from "../../../shared/previewBlocklist.js";
import {bridgedSender} from "../../../shared/shoutbox-bridge/sender.js";
import {LinkPreview, MessageType, SharedMsg} from "../../../shared/types/msg.js";
import storage from "../storage.js";
import Client from "../../client.js";
import Chan from "../../models/chan.js";
import Msg from "../../models/msg.js";
import Network from "../../models/network.js";
import outgoingFetch, {OutgoingFetchOptions} from "../outgoingFetch.js";
import {NonPublicAddressError} from "../publicAddress.js";
import * as youtube from "./youtube.js";
import {readPageMeta, type PageMeta} from "./pageMeta.js";

type FetchRequest = {
	data: Buffer;
	// Where the response came from, after redirects
	url?: string;
	type: string;
	size: number;
};
const currentFetchPromises = new Map<string, Promise<FetchRequest>>();

// Previews asked for on their own (not for a new message): who to give them to,
// and recent results
const onDemand = new WeakMap<LinkPreview, (preview: LinkPreview | null) => void>();
// Per blocklist: what it blocks also applies to a page's redirects and picture
type OnDemandCache = Map<string, {at: number; preview: LinkPreview | null}>;
const onDemandCaches = new WeakMap<PreviewBlockMatcher, OnDemandCache>();
const onDemandCacheMs = 60 * 60 * 1000;
const imageTypeRegex = /^image\/.+/;
const mediaTypeRegex = /^(audio|video)\/.+/;

export default function (client: Client, chan: Chan, msg: Msg, cleanText: string) {
	if (!Config.values.prefetch) {
		return;
	}

	// Most messages have no links: skip the rest for them
	const links = findLinksWithSchema(cleanText).length
		? linksToPreview(msg, findNetwork(client, chan)?.getTrackerInfo(), chan)
		: [];

	if (!links.length) {
		msg.previews = [];
		return;
	}

	const blocklist = previewBlocklist(client, chan);

	if (blocklist.channel(chan.name) || senderBlocked(client, chan, msg, blocklist)) {
		return;
	}

	const maxPreviews = clampPreviewsPerMessage(client.config.clientSettings.previewsPerMessage);

	msg.previews = links.reduce((cleanLinks: LinkPreview[], link) => {
		const url = normalizeURL(link.link);

		// If the URL is invalid and cannot be normalized, don't fetch it
		if (!url || blocklist.url(url)) {
			return cleanLinks;
		}

		// Only the first valid links get a preview, as many as the user's setting
		if (cleanLinks.length >= maxPreviews) {
			return cleanLinks;
		}

		// Do not fetch duplicate links twice
		if (cleanLinks.some((l) => l.link === link.link)) {
			return cleanLinks;
		}

		const preview: LinkPreview = {
			type: "loading",
			head: "",
			body: "",
			thumb: "",
			size: -1,
			link: link.link, // Send original matched link to the client
			shown: null,
		};

		cleanLinks.push(preview);
		startPreview(client, chan, msg, preview, url);

		return cleanLinks;
	}, []);
}

// The admin's, the user's and the channel's network's blocklists together,
// compiled again only when one of them changes. Kept per network, or per
// client for a channel that is on none.
type CachedBlocklist = {sources: unknown[]; matcher: PreviewBlockMatcher};
const blocklists = new WeakMap<object, CachedBlocklist>();

// A channel never moves to another network
const networkOfChan = new WeakMap<Chan, Network | null>();

function findNetwork(client: Client, chan: Chan): Network | null {
	let network = networkOfChan.get(chan);

	if (network === undefined) {
		// Test doubles of the client may have no networks
		network = client.networks?.find((n) => n.channels.includes(chan)) || null;

		// Not cached when missing: the channel may not be added yet
		if (network) {
			networkOfChan.set(chan, network);
		}
	}

	return network;
}

export function previewBlocklist(client: Client, chan?: Chan): PreviewBlockMatcher {
	const settings = client.config.clientSettings;
	const network = chan ? findNetwork(client, chan) : null;
	// Compared one by one, so an unchanged list costs no copying: the admin's
	// object is replaced on a config reload, the rest are strings
	const sources = [
		Config.values.prefetchBlocklist,
		settings[previewBlockSettings.domains],
		settings[previewBlockSettings.nicks],
		network?.previewBlockChannels,
		network?.previewBlockDomains,
		network?.previewBlockNicks,
	];
	const owner = network || client;
	const cached = blocklists.get(owner);

	if (cached && cached.sources.every((source, i) => source === sources[i])) {
		return cached.matcher;
	}

	const matcher = compilePreviewBlocklist(
		Config.values.prefetchBlocklist || {},
		{domains: sources[1], nicks: sources[2]},
		{channels: sources[3], domains: sources[4], nicks: sources[5]}
	);
	blocklists.set(owner, {sources, matcher});
	return matcher;
}

/**
 * Whether the message's sender is on the blocklist. A message a shoutbox
 * bridge relayed is also checked against the user it names, who the client
 * shows as its sender (see bridgedSender).
 */
function senderBlocked(client: Client, chan: Chan, msg: SharedMsg, blocklist: PreviewBlockMatcher) {
	if (blocklist.nick(msg.from?.nick)) {
		return true;
	}

	// The client only reads these two as bridged
	if (msg.type !== MessageType.MESSAGE && msg.type !== MessageType.ACTION) {
		return false;
	}

	const network = findNetwork(client, chan);

	if (!network) {
		return false;
	}

	const bridged = bridgedSender(msg, network.getTrackerInfo(), chan);
	return !!bridged && blocklist.nick(bridged.nick);
}

// Previews a client asked for, such as for links in history. These report
// back even when there turns out to be nothing to show, so the client stops
// waiting: as an error when asked by hand, as "none" when asked quietly (the
// client loading history previews by itself). `done` frees the request's slot.
const requestedPreviews = new WeakMap<LinkPreview, {quiet: boolean; done: () => void}>();

// A client loading history can ask for many previews at once: only a few are
// fetched at a time, the rest wait their turn, and past a point are dropped
export const requestLimits = {active: 4, waiting: 500, timeout: 30 * 1000};
const requestQueues = new WeakMap<Client, {active: number; waiting: (() => void)[]}>();

function queueRequest(client: Client, start: (done: () => void) => void) {
	let queue = requestQueues.get(client);

	if (!queue) {
		queue = {active: 0, waiting: []};
		requestQueues.set(client, queue);
	}

	const q = queue;

	const run = () => {
		q.active++;
		let finished = false;
		// A fetch that never reports back must not hold its slot forever
		const timer = setTimeout(() => done(), requestLimits.timeout);

		function done() {
			if (finished) {
				return;
			}

			finished = true;
			clearTimeout(timer);
			q.active--;
			q.waiting.shift()?.();
		}

		start(done);
	};

	if (q.active < requestLimits.active) {
		run();
		return true;
	}

	if (q.waiting.length >= requestLimits.waiting) {
		return false;
	}

	q.waiting.push(run);
	return true;
}

/**
 * Fetches the preview of one link in a message that has none, such as one
 * loaded from storage. Only links that are in the message's text count. A
 * quiet request is answered with a hidden "none" preview when there is
 * nothing to show, and isn't repeated once answered so.
 */
export function fetchRequestedPreview(
	client: Client,
	chan: Chan,
	msg: Msg,
	link: string,
	quiet = false
) {
	if (!Config.values.prefetch) {
		return false;
	}

	const found = findLinksWithSchema(cleanIrcMessage(msg.text)).some((l) => l.link === link);
	const url = found ? normalizeURL(link) : null;
	const blocklist = previewBlocklist(client, chan);

	if (
		!url ||
		blocklist.channel(chan.name) ||
		blocklist.url(url) ||
		senderBlocked(client, chan, msg, blocklist)
	) {
		return false;
	}

	msg.previews = msg.previews || [];
	let preview = msg.findPreview(link);

	if (preview) {
		// Already known, or nothing to show and asked quietly again
		if (preview.type === "none" && quiet) {
			emitPreview(client, chan, msg, preview);
			return false;
		}

		if (preview.type !== "error" && preview.type !== "none") {
			return false;
		}
	}

	if (!preview) {
		preview = {type: "loading", head: "", body: "", thumb: "", size: -1, link, shown: true};
		msg.previews.push(preview);
	} else {
		Object.assign(preview, {
			type: "loading",
			head: "",
			body: "",
			thumb: "",
			size: -1,
			shown: true,
		});
		delete preview.error;
		delete preview.message;
	}

	const requested = preview;
	const queued = queueRequest(client, (done) => {
		requestedPreviews.set(requested, {quiet, done});
		startPreview(client, chan, msg, requested, url);
	});

	// Too many waiting: forget it, so it can be asked for again later
	if (!queued) {
		msg.previews.splice(msg.previews.indexOf(requested), 1);
	}

	return queued;
}

function startPreview(client: Client, chan: Chan, msg: Msg, preview: LinkPreview, url: string) {
	const videoId = youtube.getVideoId(url);

	if (videoId) {
		previewYouTube(client, chan, msg, preview, url, videoId);
	} else {
		previewPage(client, chan, msg, preview, url, youTubePageOptions(url));
	}
}

// A link that names a media file asks for the file first: some hosts (Tenor's
// /m/ share links) answer a request that prefers HTML with a web page instead
const mediaPath =
	/\.(gifv?|png|jpe?g|webp|avif|apng|bmp|mp4|webm|mov|m4v|ogv|mp3|ogg|oga|wav|flac|m4a)$/i;

export function previewAccept(url: string): string {
	try {
		if (mediaPath.test(new URL(url).pathname)) {
			return "image/*,video/*,audio/*,*/*;q=0.8";
		}
	} catch {
		// Not a URL we can read, ask as for a page
	}

	return "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
}

function previewPage(
	client: Client,
	chan: Chan,
	msg: Msg,
	preview: LinkPreview,
	url: string,
	options: OutgoingFetchOptions = {}
) {
	fetch(
		url,
		{
			accept: previewAccept(url),
			language: client.config.browser?.language || "",
		},
		options
	)
		.then((res) => {
			// Redirected to a blocked domain
			if (res.url && previewBlocklist(client, chan).url(res.url)) {
				removePreview(client, chan, msg, preview);
				return;
			}

			parse(msg, chan, preview, res, client);
		})
		.catch((err) => {
			preview.type = "error";
			preview.error = "message";
			preview.message = err.message;
			emitPreview(client, chan, msg, preview);
		});
}

// YouTube pages send more headers than Node accepts by default
function youTubePageOptions(url: string): OutgoingFetchOptions {
	return youtube.isYouTubeLink(url) ? {maxHeaderSize: youtube.maxHeaderSize} : {};
}

function previewYouTube(
	client: Client,
	chan: Chan,
	msg: Msg,
	preview: LinkPreview,
	url: string,
	videoId: string
) {
	const language = client.config.browser?.language || "";

	fetch(youtube.getOEmbedUrl(videoId), {accept: "application/json", language})
		.then(
			(res) => youtube.parseOEmbed(res.type, res.data),
			() => null
		)
		.then((video) => {
			// No oEmbed for this video, preview the page as any other link
			if (!video) {
				return previewPage(client, chan, msg, preview, url, youTubePageOptions(url));
			}

			preview.type = "link";
			preview.head = video.title.substr(0, 100);
			preview.body = video.author.substr(0, 300);

			if (youtube.embedAllowed()) {
				preview.embed = youtube.getEmbed(videoId, url);
			}

			if (!Config.values.prefetchStorage && Config.values.disableMediaPreview) {
				return handlePreview(client, chan, msg, preview, null);
			}

			const thumb =
				normalizeURL(video.thumbnail, undefined, true) || youtube.getThumbnailUrl(videoId);

			return fetchThumbnail(preview, thumb, client, chan).then((resThumb) =>
				handlePreview(client, chan, msg, preview, resThumb)
			);
		})
		.catch((err: unknown) => {
			log.debug(`Could not preview ${preview.link}: ${String(err)}`);
			removePreview(client, chan, msg, preview);
		});
}

// Uses the thumbnail if it is an image under the allowed size
function fetchThumbnail(
	preview: LinkPreview,
	thumb: string,
	client: Client,
	chan: Chan
): Promise<FetchRequest | null> {
	if (previewBlocklist(client, chan).url(thumb)) {
		return Promise.resolve(null);
	}

	return fetch(thumb, {language: client.config.browser?.language || ""})
		.then((resThumb) => {
			if (
				resThumb !== null &&
				imageTypeRegex.test(resThumb.type) &&
				resThumb.size <= Config.values.prefetchMaxImageSize * 1024
			) {
				preview.thumbActualUrl = thumb;
			}

			return resThumb;
		})
		.catch(() => null);
}

function parseHtml(preview: LinkPreview, res: FetchRequest, client: Client, chan: Chan) {
	// TODO:
	// eslint-disable-next-line @typescript-eslint/no-misused-promises
	return new Promise((resolve: (preview: FetchRequest | null) => void) => {
		const page = readPageMeta(res.data.toString());

		return parseHtmlMedia(page, preview, client, chan)
			.then((newRes) => resolve(newRes))
			.catch(() => {
				preview.type = "link";
				preview.head = page.property("og:title")[0] || page.title;
				preview.body = page.property("og:description")[0] || page.name("description") || "";

				if (preview.head.length) {
					preview.head = preview.head.substr(0, 100);
				}

				if (preview.body.length) {
					preview.body = preview.body.substr(0, 300);
				}

				if (!Config.values.prefetchStorage && Config.values.disableMediaPreview) {
					resolve(res);
					return;
				}

				let thumb =
					page.property("og:image")[0] ||
					page.name("twitter:image:src") ||
					page.imageSrc ||
					"";

				// Make sure thumbnail is a valid and absolute url
				if (thumb.length) {
					thumb = normalizeURL(thumb, preview.link) || "";
				}

				// A YouTube page cut off before its og:image still has a known thumbnail
				if (!thumb.length) {
					const videoId = youtube.getVideoId(preview.link);

					if (videoId) {
						thumb = youtube.getThumbnailUrl(videoId);
					}
				}

				// Verify that thumbnail pic exists and is under allowed size
				if (thumb.length) {
					void fetchThumbnail(preview, thumb, client, chan).then(resolve);
				} else {
					resolve(res);
				}
			});
	});
}

function parseHtmlMedia(
	page: PageMeta,
	preview: LinkPreview,
	client: Client,
	chan: Chan
): Promise<FetchRequest> {
	return new Promise((resolve, reject) => {
		if (Config.values.disableMediaPreview) {
			reject(new Error("Media preview is disabled"));
			return;
		}

		let foundMedia = false;
		const openGraphType = page.property("og:type")[0];

		// Certain news websites may include video and audio tags,
		// despite actually being an article (as indicated by og:type).
		// If there is og:type tag, we will only select video or audio if it matches
		if (
			openGraphType &&
			!openGraphType.startsWith("video") &&
			!openGraphType.startsWith("music")
		) {
			reject(new Error("Open Graph type is not video or music"));
			return;
		}

		["video", "audio"].forEach((type) => {
			if (foundMedia) {
				return;
			}

			for (const [i, mimeType] of page.property(`og:${type}:type`).entries()) {
				if (!mimeType) {
					continue;
				}

				if (mediaTypeRegex.test(mimeType)) {
					// If we match a clean video or audio tag, parse that as a preview instead
					let mediaUrl = page.property(`og:${type}`)[i];

					if (!mediaUrl) {
						continue;
					}

					// Make sure media is a valid url
					mediaUrl = normalizeURL(mediaUrl, preview.link, true);

					// Make sure media is a valid url
					if (!mediaUrl || previewBlocklist(client, chan).url(mediaUrl)) {
						continue;
					}

					foundMedia = true;

					fetch(mediaUrl, {
						accept:
							type === "video"
								? "video/webm,video/ogg,video/*;q=0.9,application/ogg;q=0.7,audio/*;q=0.6,*/*;q=0.5"
								: "audio/webm, audio/ogg, audio/wav, audio/*;q=0.9, application/ogg;q=0.7, video/*;q=0.6; */*;q=0.5",
						language: client.config.browser?.language || "",
					})
						.then((resMedia) => {
							if (resMedia === null || !mediaTypeRegex.test(resMedia.type)) {
								return reject(new Error("Invalid media type"));
							}

							preview.type = type;
							preview.media = mediaUrl;
							preview.mediaType = resMedia.type;

							resolve(resMedia);
						})
						.catch(reject);

					break;
				}
			}
		});

		if (!foundMedia) {
			reject(new Error("No media found"));
		}
	});
}

function parse(msg: Msg, chan: Chan, preview: LinkPreview, res: FetchRequest, client: Client) {
	let promise: Promise<FetchRequest | null> | null = null;

	preview.size = res.size;

	switch (res.type) {
		case "text/html":
			preview.size = -1;
			promise = parseHtml(preview, res, client, chan);
			break;

		case "text/plain":
			preview.type = "link";
			preview.body = res.data.toString().substr(0, 300);
			break;

		case "image/png":
		case "image/gif":
		case "image/jpg":
		case "image/jpeg":
		case "image/jxl":
		case "image/webp":
		case "image/avif":
			if (!Config.values.prefetchStorage && Config.values.disableMediaPreview) {
				return removePreview(client, chan, msg, preview);
			}

			if (res.size > Config.values.prefetchMaxImageSize * 1024) {
				preview.type = "error";
				preview.error = "image-too-big";
				preview.maxSize = Config.values.prefetchMaxImageSize * 1024;
			} else {
				preview.type = "image";
				preview.thumbActualUrl = preview.link;
			}

			break;

		case "audio/midi":
		case "audio/mpeg":
		case "audio/mpeg3":
		case "audio/ogg":
		case "audio/wav":
		case "audio/x-wav":
		case "audio/x-mid":
		case "audio/x-midi":
		case "audio/x-mpeg":
		case "audio/x-mpeg-3":
		case "audio/flac":
		case "audio/x-flac":
		case "audio/mp4":
		case "audio/x-m4a":
			if (!preview.link.startsWith("https://")) {
				break;
			}

			if (Config.values.disableMediaPreview) {
				return removePreview(client, chan, msg, preview);
			}

			preview.type = "audio";
			preview.media = preview.link;
			preview.mediaType = res.type;

			break;

		case "video/webm":
		case "video/ogg":
		case "video/mp4":
			if (!preview.link.startsWith("https://")) {
				break;
			}

			if (Config.values.disableMediaPreview) {
				return removePreview(client, chan, msg, preview);
			}

			preview.type = "video";
			preview.media = preview.link;
			preview.mediaType = res.type;

			break;

		default:
			return removePreview(client, chan, msg, preview);
	}

	if (!promise) {
		return handlePreview(client, chan, msg, preview, res);
	}

	promise
		.then((newRes) => handlePreview(client, chan, msg, preview, newRes))
		.catch((err: unknown) => {
			// The page is whatever a link in a message points at: parsing it
			// can throw (deeply nested markup overflows the parser's stack)
			log.debug(`Could not parse the preview of ${preview.link}: ${String(err)}`);
			removePreview(client, chan, msg, preview);
		});
}

function handlePreview(
	client: Client,
	chan: Chan,
	msg: Msg,
	preview: LinkPreview,
	res: FetchRequest | null
) {
	const thumb = preview.thumbActualUrl || "";
	delete preview.thumbActualUrl;

	if (!thumb.length || !Config.values.prefetchStorage) {
		preview.thumb = thumb;
		return emitPreview(client, chan, msg, preview);
	}

	if (!res) {
		return emitPreview(client, chan, msg, preview);
	}

	// Get the correct file extension for the provided content-type
	// This is done to prevent user-input being stored in the file name (extension)
	const extension = mime.getExtension(res.type);

	if (!extension) {
		// For link previews, drop the thumbnail
		// For other types, do not display preview at all
		if (preview.type !== "link") {
			return removePreview(client, chan, msg, preview);
		}

		return emitPreview(client, chan, msg, preview);
	}

	storage.store(res.data, extension, (uri) => {
		preview.thumb = uri;

		emitPreview(client, chan, msg, preview);
	});
}

function emitPreview(client: Client, chan: Chan, msg: Msg, preview: LinkPreview) {
	// If there is no title but there is preview or description, set title
	// otherwise bail out and show no preview
	if (!preview.head.length && preview.type === "link") {
		if (preview.thumb.length || preview.body.length) {
			preview.head = "Untitled page";
		} else {
			return removePreview(client, chan, msg, preview);
		}
	}

	const done = onDemand.get(preview);

	if (done) {
		onDemand.delete(preview);
		return done(preview);
	}

	const request = requestedPreviews.get(preview);

	if (request) {
		requestedPreviews.delete(preview);
		request.done();
	}

	client.emit("msg:preview", {
		id: msg.id,
		chan: chan.id,
		// Ids repeat across a channel's history, the time tells them apart
		time: new Date(msg.time).getTime(),
		preview: preview,
	});
}

function removePreview(client: Client, chan: Chan, msg: Msg, preview: LinkPreview) {
	const done = onDemand.get(preview);

	if (done) {
		onDemand.delete(preview);
		done(null);
	}

	// Asked for: say there's nothing, or the client keeps waiting. Asked
	// quietly, the hidden "none" also stops the link being asked for again.
	const request = requestedPreviews.get(preview);

	if (request) {
		if (request.quiet) {
			Object.assign(preview, {type: "none", shown: false});
		} else {
			Object.assign(preview, {type: "error", error: "message", message: "No preview"});
		}

		emitPreview(client, chan, msg, preview);
		return;
	}

	// If a preview fails to load, remove the link from msg object
	// So that client doesn't attempt to display an preview on page reload
	const index = msg.previews.indexOf(preview);

	if (index > -1) {
		msg.previews.splice(index, 1);
	}
}

function getRequestHeaders(headers: Record<string, string>): HeadersInit {
	const formattedHeaders = {
		// Certain websites like Amazon only add <meta> tags to known bots,
		// lets pretend to be them to get the metadata
		"User-Agent":
			"Mozilla/5.0 (compatible; The Lounge IRC Client; +https://github.com/fHori/thelounge)" +
			" facebookexternalhit/1.1 Twitterbot/1.0",
		Accept: headers.accept || "*/*",
		"X-Purpose": "preview",
	};

	if (headers.language) {
		formattedHeaders["Accept-Language"] = headers.language;
	}

	return formattedHeaders;
}

// Links that resolve to loopback, private or other non-public addresses are
// refused (unless prefetchAllowPrivateIPs is set), so previews can't be used to
// read services on the network The Lounge runs in.
function fetchError(e: unknown) {
	const cause = e instanceof Error ? e.cause : undefined;

	if (e instanceof NonPublicAddressError) {
		return e;
	}

	if (cause instanceof NonPublicAddressError) {
		return cause;
	}

	return e instanceof Error ? e : new Error(String(e));
}

// Exported for tests
export function fetch(
	uri: string,
	headers: Record<string, string>,
	options: OutgoingFetchOptions & {maxImageBytes?: number} = {}
) {
	// Stringify the object otherwise the objects won't compute to the same value
	const cacheKey = JSON.stringify([uri, headers, options]);
	let promise = currentFetchPromises.get(cacheKey);

	if (promise) {
		return promise;
	}

	const prefetchTimeout = Config.values.prefetchTimeout;

	if (!prefetchTimeout) {
		log.warn(
			"prefetchTimeout is missing from your The Lounge configuration, defaulting to 5000 ms"
		);
	}

	promise = new Promise<FetchRequest>((resolve, reject) => {
		const chunks: Buffer[] = [];
		let buffered = 0;
		let received = 0;
		let contentLength = 0;
		let contentType: string | undefined;
		const {maxImageBytes, ...fetchOptions} = options;
		let limit = maxImageBytes ?? Config.values.prefetchMaxImageSize * 1024;

		try {
			const requestOptions: RequestInit = {
				method: "GET",
				headers: getRequestHeaders(headers),
				signal: AbortSignal.timeout(prefetchTimeout || 5000),
			};

			outgoingFetch(uri, requestOptions, {
				...fetchOptions,
				publicOnly: !Config.values.prefetchAllowPrivateIPs,
			})
				.then(async (response) => {
					const url = response.url || undefined;
					contentLength = parseInt(response.headers.get("content-length") || "0", 10);
					// Without parameters, as in "image/png; charset=binary"
					contentType =
						response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ||
						undefined;

					if (contentType && imageTypeRegex.test(contentType)) {
						// response is an image
						if (contentLength > limit || !Config.values.prefetchStorage) {
							void response.body?.cancel().catch(() => undefined);
							resolve({
								url,
								data: Buffer.alloc(0),
								type: contentType,
								size: contentLength,
							});
							return;
						}
					} else if (contentType && mediaTypeRegex.test(contentType)) {
						// We don't need to download the file any further
						void response.body?.cancel().catch(() => undefined);
						resolve({
							url,
							data: Buffer.alloc(0),
							type: contentType,
							size: contentLength,
						});
						return;
					} else {
						// if not image, limit download to the max search size
						limit =
							"prefetchMaxSearchSize" in Config.values
								? Config.values.prefetchMaxSearchSize * 1024
								: 50 * 1024;
					}

					if (!response.body) {
						throw new Error("Response body is null");
					}

					const reader = response.body.getReader();

					while (true) {
						const {done, value} = await reader.read();

						if (done) {
							break;
						}

						received += value.byteLength;
						const keep = Math.max(0, Math.min(limit - buffered, value.byteLength));

						if (keep) {
							chunks.push(Buffer.from(value.subarray(0, keep)));
							buffered += keep;
						}

						if (received > limit) {
							await reader.cancel();
							break;
						}
					}

					const size = Math.max(contentLength || 0, received);

					resolve({
						url,
						data: Buffer.concat(chunks, buffered),
						type: contentType ?? "",
						size,
					});
				})
				.catch((e) => reject(fetchError(e)));
		} catch (e) {
			return reject(fetchError(e));
		}
	});

	const removeCache = () => currentFetchPromises.delete(cacheKey);

	promise.then(removeCache).catch(removeCache);

	currentFetchPromises.set(cacheKey, promise);

	return promise;
}

function normalizeURL(link: string, baseLink?: string, disallowHttp = false) {
	try {
		const url = new URL(link, baseLink);

		// Only fetch http and https links
		if (url.protocol !== "http:" && url.protocol !== "https:") {
			return undefined;
		}

		if (disallowHttp && url.protocol === "http:") {
			return undefined;
		}

		// Do not fetch links without hostname or ones that contain authorization
		if (!url.hostname || url.username || url.password) {
			return undefined;
		}

		// Drop hash from the url, if any
		url.hash = "";

		return url.toString();
	} catch {
		// if an exception was thrown, the url is not valid
	}

	return undefined;
}

// The links a client was given for a conversation's details page, with the
// message each is from. Only these can be asked a preview for.
const offeredLinks = new WeakMap<Client, Map<string, SharedMsg>>();
const maxOfferedLinks = 5000;
const offeredKey = (chan: Chan, link: string) => `${chan.id} ${link}`;

export function offerLink(client: Client, chan: Chan, msg: SharedMsg, link: string) {
	let offered = offeredLinks.get(client);

	if (!offered) {
		offered = new Map();
		offeredLinks.set(client, offered);
	}

	const key = offeredKey(chan, link);
	offered.delete(key);
	offered.set(key, msg);

	if (offered.size > maxOfferedLinks) {
		offered.delete(offered.keys().next().value!);
	}
}

/**
 * The preview of a link from older history, which has none stored (previews
 * are made when a message arrives). Same rules, fetching and storage as for new
 * messages; results are kept for an hour. The link must have been offered.
 */
export function previewFor(client: Client, chan: Chan, link: string): Promise<LinkPreview | null> {
	const from = offeredLinks.get(client)?.get(offeredKey(chan, link));

	if (!Config.values.prefetch || !from) {
		return Promise.resolve(null);
	}

	const url = normalizeURL(link);
	const blocklist = previewBlocklist(client, chan);

	if (
		!url ||
		blocklist.channel(chan.name) ||
		blocklist.url(url) ||
		senderBlocked(client, chan, from, blocklist)
	) {
		return Promise.resolve(null);
	}

	let onDemandCache = onDemandCaches.get(blocklist);

	if (!onDemandCache) {
		onDemandCache = new Map();
		onDemandCaches.set(blocklist, onDemandCache);
	}

	const cache = onDemandCache;
	const cached = cache.get(url);

	if (cached && Date.now() - cached.at < onDemandCacheMs) {
		return Promise.resolve(cached.preview);
	}

	const preview: LinkPreview = {
		type: "loading",
		head: "",
		body: "",
		thumb: "",
		size: -1,
		link,
		shown: null,
	};
	// Only what parse() and the storage step look at
	const msg = {id: -1, previews: [preview]} as unknown as Msg;

	return new Promise((resolve) => {
		let timer: NodeJS.Timeout | undefined = undefined;

		const finish = (result: LinkPreview | null) => {
			clearTimeout(timer);
			// An image over the size limit is there, only not shown
			const usable =
				result &&
				result.type !== "loading" &&
				(result.type !== "error" || result.error === "image-too-big")
					? result
					: null;

			if (cache.size > 500) {
				cache.delete(cache.keys().next().value!);
			}

			cache.set(url, {at: Date.now(), preview: usable});
			resolve(usable);
		};

		timer = setTimeout(() => {
			onDemand.delete(preview);
			finish(null);
		}, 20000);

		onDemand.set(preview, finish);

		fetch(url, {
			accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
			language: client.config.browser?.language || "",
		})
			.then((res) => {
				// Redirected to a blocked domain
				if (res.url && blocklist.url(res.url)) {
					onDemand.delete(preview);
					finish(null);
					return;
				}

				parse(msg, chan, preview, res, client);
			})
			.catch(() => {
				onDemand.delete(preview);
				finish(null);
			});
	});
}
