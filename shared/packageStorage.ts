/**
 * Per-user storage for packages' client modules (api.storage): small JSON
 * values by key, saved with the user and sent to each of their browsers.
 * Kept small: all of it goes to every browser on connect.
 */

export const packageStorageLimits = {
	keyLength: 100,
	keys: 200,
	// JSON length of one value, and of all of one package's values
	value: 256 * 1024,
	total: 1024 * 1024,
} as const;

const keyRegex = /^[\w.:-]+$/;

export type PackageStorageReply =
	{ok: true} | {ok: false; error: "unavailable" | "invalid-or-over-quota"};

export type PackageStore = Record<string, unknown>;

export function isPackageStorageKey(key: unknown): key is string {
	return (
		typeof key === "string" &&
		key.length > 0 &&
		key.length <= packageStorageLimits.keyLength &&
		keyRegex.test(key) &&
		!Object.hasOwn(Object.prototype, key)
	);
}

/**
 * The package's store with `key` set to `value` (null removes it), or null
 * when that breaks a limit or the value isn't plain JSON.
 */
export function setPackageStorage(
	store: PackageStore | undefined,
	key: unknown,
	value: unknown
): PackageStore | null {
	if (!isPackageStorageKey(key)) {
		return null;
	}

	const next: PackageStore = {...store};

	if (value === null || value === undefined) {
		delete next[key];
		return next;
	}

	let json: string;

	try {
		json = JSON.stringify(value);
	} catch {
		return null;
	}

	if (typeof json !== "string" || json.length > packageStorageLimits.value) {
		return null;
	}

	// Through JSON, so only plain data is kept
	next[key] = JSON.parse(json) as unknown;

	if (
		Object.keys(next).length > packageStorageLimits.keys ||
		JSON.stringify(next).length > packageStorageLimits.total
	) {
		return null;
	}

	return next;
}
