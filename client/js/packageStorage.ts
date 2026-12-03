import {reactive} from "vue";
import socket from "./socket";
import {store} from "./store";

/**
 * Packages' client module storage (api.storage): per user, saved on the server
 * and the same in each of their browsers. One reactive object per package.
 */

const stores = reactive(new Map<string, Record<string, unknown>>());

export function packageStore(pkg: string): Record<string, unknown> {
	let s = stores.get(pkg);

	if (!s) {
		stores.set(pkg, {});
		s = stores.get(pkg)!;
	}

	return s;
}

socket.on("package:storage:all", (all) => {
	for (const [pkg, values] of Object.entries(all || {})) {
		const s = packageStore(pkg);

		for (const key of Object.keys(s)) {
			if (!(key in values)) {
				delete s[key];
			}
		}

		Object.assign(s, values);
	}
});

socket.on("package:storage:changed", ({pkg, key, value}) => {
	const s = packageStore(pkg);

	if (value === null || value === undefined) {
		delete s[key];
	} else {
		s[key] = value;
	}
});

// On every (re)connection, and now if this loads after it
socket.on("init", () => socket.emit("package:storage:get"));

if (store.state.appLoaded) {
	socket.emit("package:storage:get");
}

export function setPackageStorage(pkg: string, key: string, value: unknown) {
	socket.emit("package:storage:set", {pkg, key, value});
}

// Site icons of networks' domains, asked once per page load
const favicons = new Map<string, Promise<string | null>>();
const waiting = new Map<string, (dataUrl: string | null) => void>();

socket.on("network:favicon", ({uuid, dataUrl}) => {
	waiting.get(uuid)?.(dataUrl);
	waiting.delete(uuid);
});

export function networkFavicon(uuid: string): Promise<string | null> {
	let result = favicons.get(uuid);

	if (!result) {
		result = new Promise((resolve) => {
			waiting.set(uuid, resolve);
			socket.emit("network:favicon", {uuid});
			// No answer (offline, or the fetch hangs): give up, ask again later
			setTimeout(() => {
				if (waiting.get(uuid) === resolve) {
					waiting.delete(uuid);
					favicons.delete(uuid);
					resolve(null);
				}
			}, 20000);
		});
		favicons.set(uuid, result);
	}

	return result;
}
