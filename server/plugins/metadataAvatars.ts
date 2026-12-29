import log from "../log.js";
import Config from "../config.js";
import storage from "./storage.js";
import {fetch as previewFetch} from "./irc-events/link.js";

// Avatars from IRC metadata. Browsers never load them from the address a user
// set: the server fetches them the way it fetches link previews (public
// addresses only, a time and size limit), keeps raster images only, and hands
// out its stored copy. Without prefetch storage there are no avatars.

const MAX_BYTES = 512 * 1024;
const MAX_ENTRIES = 2000;
const MAX_ACTIVE = 2;
const MAX_WAITING = 200;
const KEEP_MS = 24 * 60 * 60 * 1000;
const FAILED_MS = 60 * 60 * 1000;

type Entry = {
	path?: string;
	// When a stored copy should be fetched again, or a failure tried again
	until: number;
	pending: boolean;
	waiters: Array<() => void>;
};

// Checked against the bytes, not the Content-Type the remote host claims
function imageExtension(data: Buffer): string | null {
	if (data.length < 12) {
		return null;
	}

	if (data[0] === 0x89 && data.toString("latin1", 1, 4) === "PNG") {
		return "png";
	}

	if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
		return "jpg";
	}

	if (data.toString("latin1", 0, 4) === "GIF8") {
		return "gif";
	}

	if (data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") {
		return "webp";
	}

	return null;
}

class MetadataAvatars {
	private entries = new Map<string, Entry>();
	private queue: string[] = [];
	private active = 0;

	// Replaced in tests
	fetcher = (url: string) =>
		previewFetch(url, {accept: "image/png,image/jpeg,image/gif,image/webp"});

	enabled() {
		return Config.values.prefetchStorage === true;
	}

	/**
	 * The stored copy of `url`, if there is one now. Otherwise starts fetching
	 * it (unless it failed recently) and calls `ready` once it is stored.
	 */
	get(url: string, ready?: () => void): string | undefined {
		if (!this.enabled()) {
			return undefined;
		}

		const now = Date.now();
		let entry = this.entries.get(url);

		if (entry) {
			// Most recently used last, so the oldest are dropped first
			this.entries.delete(url);
			this.entries.set(url, entry);

			if (entry.pending || now < entry.until) {
				if (entry.pending && ready) {
					entry.waiters.push(ready);
				}

				return entry.path;
			}
		} else {
			entry = {until: 0, pending: false, waiters: []};
			this.entries.set(url, entry);
			this.evict();
		}

		if (this.queue.length >= MAX_WAITING) {
			return entry.path;
		}

		entry.pending = true;

		if (ready) {
			entry.waiters.push(ready);
		}

		this.queue.push(url);
		this.next();

		return entry.path;
	}

	private evict() {
		for (const [url, entry] of this.entries) {
			if (this.entries.size <= MAX_ENTRIES) {
				break;
			}

			if (entry.pending) {
				continue;
			}

			this.entries.delete(url);

			if (entry.path) {
				storage.dereference(entry.path);
			}
		}
	}

	private next() {
		while (this.active < MAX_ACTIVE && this.queue.length > 0) {
			const url = this.queue.shift()!;
			this.active++;
			void this.load(url).finally(() => {
				this.active--;
				this.next();
			});
		}
	}

	private async load(url: string) {
		let data: Buffer | null = null;
		let extension: string | null = null;

		try {
			const res = await this.fetcher(url);
			const limit = Math.min(MAX_BYTES, Config.values.prefetchMaxImageSize * 1024);

			// A short body means it was cut off at the size limit
			if (res.size <= limit && res.data.length === res.size) {
				extension = imageExtension(res.data);
				data = extension ? res.data : null;
			}
		} catch (e) {
			log.debug(`Metadata avatar not fetched: ${e instanceof Error ? e.message : String(e)}`);
		}

		const path = data && extension ? await this.store(data, extension) : "";
		const entry = this.entries.get(url);

		if (!entry) {
			if (path) {
				storage.dereference(path);
			}

			return;
		}

		if (path) {
			if (entry.path && entry.path !== path) {
				storage.dereference(entry.path);
			} else if (entry.path === path) {
				// store() counted the same file again
				storage.dereference(path);
			}

			entry.path = path;
			entry.until = Date.now() + KEEP_MS;
		} else {
			// Keep an older copy if there is one, but don't ask again soon
			entry.until = Date.now() + FAILED_MS;
		}

		entry.pending = false;
		const waiters = entry.waiters;
		entry.waiters = [];
		waiters.forEach((fn) => fn());
	}

	private store(data: Buffer, extension: string) {
		return new Promise<string>((resolve) => storage.store(data, extension, resolve));
	}

	/** For tests */
	reset() {
		this.entries.clear();
		this.queue = [];
		this.active = 0;
	}
}

export default new MetadataAvatars();
