// @ts-nocheck
// The Lounge - https://github.com/thelounge/thelounge
/* global clients */
"use strict";

const cacheName = "__HASH__";
// Remote CSS that custom stylesheets @import, kept across updates
const remoteCssCache = "remote-css";
// When each of those was last used, and the URL it was downloaded from
const remoteCssInfoCache = "remote-css-info";
const remoteCssMaxAge = 14 * 24 * 60 * 60 * 1000;
// auth/ redirects to the OIDC provider and back, which must not be cached or proxied
const excludedPathsFromCache = /^(?:socket\.io|storage|uploads|cdn-cgi|auth)\//;

self.addEventListener("install", function () {
	self.skipWaiting();
});

self.addEventListener("activate", function (event) {
	event.waitUntil(
		caches
			.keys()
			.then((names) =>
				Promise.all(
					names
						.filter(
							(name) =>
								![cacheName, remoteCssCache, remoteCssInfoCache].includes(name)
						)
						.map((name) => caches.delete(name))
				)
			)
	);

	event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", function (event) {
	if (event.request.method !== "GET") {
		return;
	}

	const url = event.request.url;
	const scope = self.registration.scope;

	// Skip cross-origin requests, except for stylesheets
	if (!url.startsWith(scope)) {
		if (
			event.request.destination === "style" &&
			url.startsWith("https:") &&
			new URL(url).origin !== self.location.origin
		) {
			// Without the saved copies (storage full or blocked), load it as usual
			event.respondWith(remoteCss(event).catch(() => fetch(event.request)));
		}

		return;
	}

	const path = url.substring(scope.length);

	// Skip ignored paths. Userscript managers don't see page loads answered here,
	// so they wouldn't offer to install a package's userscript
	if (excludedPathsFromCache.test(path) || /\.user\.js(?:\?|$)/.test(path)) {
		return;
	}

	event.respondWith(isVersioned(path) ? cacheOrNetwork(event) : networkOrCache(event));
});

// URLs that name one version of a file (see server/staticAssets.ts)
function isVersioned(path) {
	return (
		/[?&]v=/.test(path) ||
		/^(?:assets\/[^/]+-[\w-]{8,}\.[a-z0-9]+|js\/loading-error-handlers-[0-9a-f]{8}\.js)$/.test(
			path
		)
	);
}

async function cacheOrNetwork(event) {
	const cache = await caches.open(cacheName);
	const cached = await cache.match(event.request);

	return cached || networkOrCache(event, "default");
}

async function putInCache(request, response) {
	const cache = await caches.open(cacheName);
	await cache.put(request, response);
}

async function cleanRedirect(response) {
	// Not all browsers support the Response.body stream, so fall back
	// to reading the entire body into memory as a blob.
	const bodyPromise = "body" in response ? Promise.resolve(response.body) : response.blob();

	const body = await bodyPromise;

	// new Response() is happy when passed either a stream or a Blob.
	return new Response(body, {
		headers: response.headers,
		status: response.status,
		statusText: response.statusText,
	});
}

async function networkOrCache(event, cacheMode = "no-cache") {
	try {
		let response = await fetch(event.request, {
			cache: cacheMode,
			redirect: "follow",
		});

		if (response.redirected) {
			response = await cleanRedirect(response.clone());
		}

		if (response.ok) {
			if (cacheName !== "dev") {
				event.waitUntil(putInCache(event.request, response));
			}

			return response.clone();
		}

		throw new Error(`Request failed with HTTP ${response.status}`);
	} catch (e) {
		// eslint-disable-next-line no-console
		console.error(e.message, event.request.url);

		if (event.clientId) {
			const client = await clients.get(event.clientId);

			if (client) {
				client.postMessage({
					type: "fetch-error",
					message: e.message,
				});
			}
		}

		const cache = await caches.open(cacheName);
		const matching = await cache.match(event.request);

		return matching || Promise.reject("request-not-in-cache");
	}
}

// The saved copy if there is one; checkRemoteCss keeps it up to date
async function remoteCss(event) {
	const url = event.request.url;
	const cache = await caches.open(remoteCssCache);
	const cached = await cache.match(url);

	if (cached) {
		event.waitUntil(
			remoteCssInfo(url).then((info) => setRemoteCssInfo(url, info?.from || url))
		);
		return servedCss(cached);
	}

	// Only hosts that allow cross-site reads can be saved and compared. Ask
	// the normal way at the same time, so that others don't take longer.
	const plain = fetch(event.request);
	plain.catch(() => {});
	const readable = await fetchCss(url, "no-cache");

	if (!readable) {
		return plain;
	}

	event.waitUntil(
		Promise.all([cache.put(url, readable.clone()), setRemoteCssInfo(url, url)]).catch(() => {})
	);

	return servedCss(readable.clone());
}

// no-store, or the page would reuse what it has in memory instead of asking
// here again after an update
function servedCss(response) {
	// A new response loses the final URL, which relative URLs in the CSS need
	if (response.redirected) {
		return response;
	}

	return new Response(response.body, {
		headers: {
			"Content-Type": response.headers.get("Content-Type"),
			"Cache-Control": "no-store",
		},
	});
}

// null unless it is CSS from a host that lets us read it
async function fetchCss(url, cacheMode) {
	try {
		const response = await fetch(url, {
			mode: "cors",
			credentials: "omit",
			referrerPolicy: "no-referrer",
			cache: cacheMode,
		});
		const isCss = /^text\/css\b/i.test(response.headers.get("Content-Type") || "");
		return response.ok && isCss ? response : null;
	} catch {
		return null;
	}
}

async function remoteCssInfo(url) {
	const info = await (await caches.open(remoteCssInfoCache)).match(url);
	return info ? info.json() : null;
}

async function setRemoteCssInfo(url, from) {
	const cache = await caches.open(remoteCssInfoCache);
	await cache.put(url, new Response(JSON.stringify({used: Date.now(), from})));
}

// Downloads one saved stylesheet again: "same", "changed" or "failed"
async function updateRemoteCss(cache, url, force) {
	const info = await remoteCssInfo(url);

	if (!info || Date.now() - info.used > remoteCssMaxAge) {
		await cache.delete(url);
		await (await caches.open(remoteCssInfoCache)).delete(url);
		return "same";
	}

	let from = info.from;
	let fresh = null;

	if (force) {
		// A new URL gets past a CDN's own copy. Later checks keep using it, or
		// they would bring that older copy back.
		const unique = new URL(url);
		unique.searchParams.set("v", Date.now().toString(36));
		from = unique.href;
		fresh = await fetchCss(from, "reload");
	}

	if (!fresh) {
		from = force ? url : from;
		fresh = await fetchCss(from, force ? "reload" : "no-cache");
	}

	if (!fresh) {
		return "failed";
	}

	const old = await cache.match(url);
	const changed = !old || (await old.text()) !== (await fresh.clone().text());

	if (changed) {
		await cache.put(url, fresh);
	}

	const cacheInfo = await caches.open(remoteCssInfoCache);
	await cacheInfo.put(url, new Response(JSON.stringify({used: info.used, from})));

	return changed ? "changed" : "same";
}

async function checkRemoteCss(event) {
	const cache = await caches.open(remoteCssCache);
	const requests = await cache.keys();
	const results = await Promise.all(
		requests.map((request) =>
			updateRemoteCss(cache, request.url, event.data.force).catch(() => "failed")
		)
	);
	const changed = results.includes("changed");

	if (changed) {
		for (const client of await clients.matchAll({type: "window"})) {
			// The page that asked gets the reply below
			if (client.id !== event.source?.id) {
				client.postMessage({type: "css-changed"});
			}
		}
	}

	event.ports[0].postMessage({changed, failed: results.includes("failed")});
}

self.addEventListener("message", function (event) {
	if (event.data.type === "css-check") {
		event.waitUntil(checkRemoteCss(event));
		return;
	}

	showNotification(event, event.data);
});

self.addEventListener("push", function (event) {
	if (!event.data) {
		return;
	}

	showNotification(event, event.data.json());
});

function showNotification(event, payload) {
	if (payload.type !== "notification") {
		return;
	}

	// get current notification, close it, and draw new
	event.waitUntil(
		self.registration
			.getNotifications({
				tag: `chan-${payload.chanId}`,
			})
			.then((notifications) => {
				for (const notification of notifications) {
					notification.close();
				}

				return self.registration.showNotification(payload.title, {
					tag: `chan-${payload.chanId}`,
					badge: "img/icon-alerted-black-transparent-bg-72x72px.png",
					icon: "img/icon-alerted-grey-bg-192x192px.png",
					body: payload.body,
					timestamp: payload.timestamp,
				});
			})
	);
}

self.addEventListener("notificationclick", function (event) {
	event.notification.close();

	event.waitUntil(
		clients
			.matchAll({
				includeUncontrolled: true,
				type: "window",
			})
			.then((clientList) => {
				if (clientList.length === 0) {
					if (clients.openWindow) {
						return clients.openWindow(`.#/${event.notification.tag}`);
					}

					return;
				}

				const client = findSuitableClient(clientList);

				client.postMessage({
					type: "open",
					channel: event.notification.tag,
				});

				if ("focus" in client) {
					client.focus();
				}
			})
	);
});

function findSuitableClient(clientList) {
	for (let i = 0; i < clientList.length; i++) {
		const client = clientList[i];

		if (client.focused || client.visibilityState === "visible") {
			return client;
		}
	}

	return clientList[0];
}
