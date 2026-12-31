import {
	computed,
	defineComponent,
	h,
	markRaw,
	onBeforeUnmount,
	onMounted,
	reactive,
	toRaw,
	ref,
	watch,
	type Component,
	type PropType,
} from "vue";
import {store} from "./store";
import {channelView, networkView, themeView} from "./themeView";
import {
	avatarStyle,
	avatarUrl,
	clearAvatars,
	setAvatarLookup,
	setAvatars,
	type AvatarEntry,
} from "./avatars";
import type {ThemeChannel, ThemeNetwork} from "../../shared/types/theme-view";
import {packageFileUrl} from "../../shared/packageFiles";
import {navigate, switchToChannel} from "./router";
import {feature} from "./features";
import {browseChannels, backToConversation} from "./helpers/browseChannels";
import {getProfile, toggleProfilePanel} from "./profiles";
import {openConversation, sendMessage} from "./helpers/openConversation";
import eventbus from "./eventbus";
import socket from "./socket";
import ProfileCard from "../components/ProfileCard.vue";
import {
	networkFavicon,
	packageStorageReady,
	packageStore,
	setPackageStorage,
} from "./packageStorage";
import type {ClientChan, ClientNetwork} from "./types";
import {profileRefreshHooks} from "./profileRefreshHooks";
import {trackerProfileHooks, type ThemeTrackerProfileQuery} from "./trackerProfileHooks";

/**
 * Client modules (API version 1, documented in docs/theme-api/client.md). A
 * theme's module loads while the theme is selected, other packages' load for
 * everyone; the default export is called once with the API below.
 *
 * What a module gets is what the API promises to keep: read-only views (see
 * themeView.ts) instead of the store and its objects, and actions that take
 * ids. Additions don't change the version; api.has() tells what is there.
 */

export const themeApiVersion = 1;

export const slotNames = [
	"sidebar.rail.end",
	"network.header",
	"footer.start",
	"chat.header.title",
	"settings.top",
	"settings.trackers",
	"help.top",
	"connect.top",
	"chat.overlay",
] as const;

export type SlotName = (typeof slotNames)[number];

// Pages modules add to a network's settings, under Extensions
export type NetworkPage = {id: string; label: string; component: Component; theme: string};
export const networkPages = reactive<NetworkPage[]>([]);

export type NickClick = {
	event: MouseEvent;
	element: Element;
	nick: string;
	network: ClientNetwork | null | undefined;
	channel: ClientChan | null | undefined;
};

// What modules get: the same with views
type NickClickArgs = Omit<NickClick, "network" | "channel"> & {
	network: ThemeNetwork | null;
	channel: ThemeChannel | null;
};

const hookNames = ["nick.click", "nick.open", "profile.refresh", "tracker.profile"] as const;
type HookName = (typeof hookNames)[number];
type Hook<T> = {theme: string; id: number; fn: (arg: T) => unknown};
const nickClickHooks: Hook<NickClickArgs>[] = [];
const nickOpenHooks: Hook<Omit<NickClickArgs, "event" | "element">>[] = [];

/** Whether a module took this click on a name (returned true). */
export function runNickClick({network, channel, ...click}: NickClick): boolean {
	const args = Object.freeze({
		...click,
		network: network ? networkView(network) : null,
		channel: channel ? channelView(channel) : null,
	});

	// Every module hears that someone was opened, whoever takes the click
	for (const hook of [...nickOpenHooks]) {
		try {
			hook.fn(Object.freeze({nick: args.nick, network: args.network, channel: args.channel}));
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Theme ${hook.theme}: nick.open hook failed`, e);
		}
	}

	for (const hook of [...nickClickHooks]) {
		try {
			if (hook.fn(args) === true) {
				return true;
			}
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Theme ${hook.theme}: nick.click hook failed`, e);
		}
	}

	return false;
}

// Package names make load timing irrelevant. Within one package, use registration order.
function registrationOrder(a: {theme: string; id: number}, b: {theme: string; id: number}) {
	return a.theme === b.theme ? a.id - b.id : a.theme < b.theme ? -1 : 1;
}

type Registration = {id: number; component: Component; theme: string};

export const slots = reactive(new Map<SlotName, Registration[]>());
let nextId = 1;
let loadedTheme: string | null = null;

export function removeRegistration(name: SlotName, id: number) {
	slots.set(
		name,
		(slots.get(name) || []).filter((r) => r.id !== id)
	);
}

// Calls to packages' server methods waiting for an answer
const pendingRpc = new Map<string, (r: {result?: unknown; error?: string}) => void>();
const pushListeners = new Map<string, ((data: unknown) => void)[]>(); // `${pkg} ${event}`
let rpcCounter = 0;

socket.on("package:rpc:result", (r) => {
	pendingRpc.get(r.id)?.(r);
	pendingRpc.delete(r.id);
});

socket.on("package:push", (p) => {
	for (const fn of pushListeners.get(`${p.pkg} ${p.event}`) || []) {
		try {
			fn(p.data);
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Package ${p.pkg}: ${p.event} listener failed`, e);
		}
	}
});

export function onAuthenticatedConnection(fn: () => void) {
	return watch(
		() => store.state.isConnected,
		(connected) => {
			if (connected) {
				void Promise.resolve()
					.then(fn)
					.catch((e) => {
						// eslint-disable-next-line no-console
						console.error("A package's init listener failed", e);
					});
			}
		},
		{immediate: true, flush: "sync"}
	);
}

// The profile card for modules, which have views and not the store's objects
const ModuleProfileCard = defineComponent({
	name: "ModuleProfileCard",
	props: {
		channel: {type: Object as PropType<ThemeChannel>, required: true},
		nick: {type: String, required: true},
	},
	setup(props, {slots: children}) {
		return () => {
			const found = store.getters.findChannel(props.channel.id);
			return found ? h(ProfileCard, {...found, nick: props.nick}, children) : null;
		};
	},
});

const capabilities = new Set<string>([
	...slotNames.map((name) => `slot:${name}`),
	...hookNames.map((name) => `hook:${name}`),
	"storage.ready",
]);

const withNetwork = (uuid: string, fn: (network: ClientNetwork) => void) => {
	const network = store.getters.findNetwork(uuid);

	if (network) {
		fn(network);
	}
};

const withChannel = (id: number, fn: (channel: ClientChan) => void) => {
	const channel = store.getters.findChannel(id)?.channel;

	if (channel) {
		fn(channel);
	}
};

export function apiFor(theme: string) {
	const pkg = decodeURIComponent(theme);

	return Object.freeze({
		rpc(method: string, args?: unknown): Promise<unknown> {
			return new Promise((resolve, reject) => {
				const id = `p${++rpcCounter}`;
				const timer = setTimeout(() => {
					pendingRpc.delete(id);
					reject(new Error("timed out"));
				}, 30000);

				pendingRpc.set(id, (r) => {
					clearTimeout(timer);

					if (r.error) {
						reject(new Error(r.error));
					} else {
						resolve(r.result);
					}
				});
				socket.emit("package:rpc", {pkg, id, method, args});
			});
		},
		onPush(event: string, fn: (data: unknown) => void) {
			const key = `${pkg} ${event}`;
			pushListeners.set(key, [...(pushListeners.get(key) || []), fn]);

			return () => {
				pushListeners.set(
					key,
					(pushListeners.get(key) || []).filter((listener) => listener !== fn)
				);
			};
		},
		onInit: onAuthenticatedConnection,
		socketConnected: () => socket.connected,
		version: themeApiVersion,
		/** Whether this Lounge has a slot ("slot:chat.overlay"), hook ("hook:nick.open") or "storage.ready". */
		has: (capability: string) => capabilities.has(capability),
		// Components use setup(); the options API (mounted, methods...) is off in this build
		vue: Object.freeze({
			h,
			computed,
			ref,
			reactive,
			watch,
			defineComponent,
			onMounted,
			onBeforeUnmount,
		}),
		view: themeView,
		feature,
		actions: Object.freeze({
			openChannel: (id: number) => withChannel(id, switchToChannel),
			navigate,
			browseChannels: (network: string) => withNetwork(network, browseChannels),
			backToConversation,
			toggleSidebar: () => store.commit("toggleSidebar"),
			toggleUserlist: () => store.commit("toggleUserlist"),
			toggleProfilePanel,
			openQuickSwitcher: () => store.commit("quickSwitcherOpen", true),
			openHome() {
				if (feature("homeDms")) {
					store.commit("homeOpen", true);
					// Home is in the sidebar
					store.commit("sidebarOpen", true);
				}
			},
			toggleMentions() {
				eventbus.emit("mentions:toggle");
			},
			openConversation: (network: string, nick: string, text?: string) =>
				withNetwork(network, (found) => openConversation(found, nick, text)),
			sendMessage: (channel: number, text: string) =>
				withChannel(channel, (found) => sendMessage(found, text)),
		}),
		// Profile pictures this package has, shown by core or by the theme
		avatars: Object.freeze({
			set: (entries: readonly AvatarEntry[]) => setAvatars(pkg, entries),
			clear: () => clearAvatars(pkg),
			loading: (network: string, nick: string, done: Promise<unknown>) =>
				setAvatarLookup(network, nick, done),
			url: (network: string, nick: string) => avatarUrl(network, nick),
			style: (network: string, nick: string) => avatarStyle(network, nick),
		}),
		// Who someone is (WHOIS, asked quietly): reactive {loading, profile}
		profiles: Object.freeze({
			get: (channelId: number, nick: string, refresh = false) =>
				getProfile(channelId, nick, refresh),
		}),
		components: Object.freeze({ProfileCard: markRaw(ModuleProfileCard)}),
		// Per user, the same in each of their browsers: small JSON values by key
		storage: Object.freeze({
			// Resolves once the saved values are here: until then get() has none
			ready: packageStorageReady,
			get: (key: string) => packageStore(pkg)[key],
			set: (key: string, value: unknown) => setPackageStorage(pkg, key, value),
			// Reactive: read it in a computed or render to follow changes
			all: () => packageStore(pkg) as Readonly<Record<string, unknown>>,
		}),
		networks: Object.freeze({
			// The site icon of the network's domain, a data: URL, or null.
			// refresh: ask the site again instead of using a kept answer
			favicon: (network: string, options?: {refresh?: boolean}) =>
				networkFavicon(network, options?.refresh === true),
		}),
		privateAssets: Object.freeze({
			async get(path: string): Promise<Blob | null> {
				if (!socket.connected || !store.state.isConnected) {
					return null;
				}

				try {
					const token = await socket
						.timeout(5000)
						.emitWithAck("package:asset:ticket", {pkg, path});

					if (!token) {
						return null;
					}

					const url = new URL(
						`storage/package-private/${theme}/${path.split("/").map(encodeURIComponent).join("/")}`,
						document.baseURI
					);
					const response = await fetch(url, {
						headers: {Authorization: `Bearer ${token}`},
						redirect: "error",
						cache: "no-store",
						signal: AbortSignal.timeout(10000),
					});
					return response.ok ? await response.blob() : null;
				} catch {
					return null;
				}
			},
		}),
		networkPages: Object.freeze({
			register(id: string, label: string, component: Component) {
				if (!/^[a-z0-9-]{1,40}$/.test(id) || typeof label !== "string" || !label) {
					// eslint-disable-next-line no-console
					console.warn(
						`Theme ${theme}: a network page needs an id (a-z, 0-9, -) and a label`
					);
					return;
				}

				const page = {
					id: `${theme}:${id}`,
					label: label.slice(0, 40),
					component: markRaw(component),
					theme,
				};

				if (networkPages.some((registered) => registered.id === page.id)) {
					return;
				}

				networkPages.push(page);
				networkPages.sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));

				return () => {
					const index = networkPages.findIndex(
						(registered) => toRaw(registered) === page
					);

					if (index !== -1) {
						networkPages.splice(index, 1);
					}
				};
			},
		}),
		hooks: Object.freeze({
			register(
				name: HookName,
				fn:
					| ((click: NickClickArgs) => unknown)
					| ((query: ThemeTrackerProfileQuery) => unknown)
			) {
				if (!(hookNames as readonly string[]).includes(name) || typeof fn !== "function") {
					// eslint-disable-next-line no-console
					console.warn(`Theme ${theme}: there is no hook "${name}"`);
					return;
				}

				const list: {theme: string; id: number; fn: (arg: never) => unknown}[] = {
					"nick.click": nickClickHooks,
					"nick.open": nickOpenHooks,
					"profile.refresh": profileRefreshHooks,
					"tracker.profile": trackerProfileHooks,
				}[name];
				const hook = {theme, fn, id: nextId++};
				list.push(hook);
				list.sort(registrationOrder);

				return () => {
					const index = list.indexOf(hook);

					if (index !== -1) {
						list.splice(index, 1);
					}
				};
			},
		}),
		slots: Object.freeze({
			register(name: SlotName, component: Component) {
				if (!(slotNames as readonly string[]).includes(name)) {
					// eslint-disable-next-line no-console
					console.warn(`Theme ${theme}: there is no slot "${name}"`);
					return;
				}

				const id = nextId++;
				slots.set(
					name,
					[...(slots.get(name) || []), {id, component: markRaw(component), theme}].sort(
						registrationOrder
					)
				);
				return () => removeRegistration(name, id);
			},
		}),
	});
}

/** Loads the selected theme's client module, if it has one. */
export async function loadThemeModule() {
	const theme = store.state.serverConfiguration?.themes.find(
		(t) => t.name === store.state.settings.theme
	);
	const name = theme?.client ? theme.name : null;

	if (name === loadedTheme) {
		return;
	}

	// A module can't be unloaded: start over without it (or with the new one)
	if (loadedTheme !== null) {
		window.location.reload();
		return;
	}

	if (!theme?.client || /[?&]nomodules/.test(window.location.search)) {
		return;
	}

	loadedTheme = theme.name;

	try {
		const url = new URL(packageFileUrl(theme.name, theme.client), document.baseURI).href;
		const mod = (await import(/* @vite-ignore */ url)) as {
			default?: (api: ReturnType<typeof apiFor>) => void;
		};

		if (typeof mod.default === "function") {
			mod.default(apiFor(theme.name));
		}
	} catch (e) {
		// eslint-disable-next-line no-console
		console.error(`Theme ${theme.name}: its client module failed to load`, e);
	}
}

const loadedPackages = new Set<string>();

/** Loads the client modules of non-theme packages (once each). */
export async function loadPackageModules() {
	if (/[?&]nomodules/.test(window.location.search)) {
		return;
	}

	for (const mod of store.state.serverConfiguration?.packageModules || []) {
		if (loadedPackages.has(mod.name)) {
			continue;
		}

		loadedPackages.add(mod.name);

		try {
			const url = new URL(packageFileUrl(mod.name, mod.client), document.baseURI).href;
			const imported = (await import(/* @vite-ignore */ url)) as {
				default?: (api: ReturnType<typeof apiFor>) => void;
			};

			if (typeof imported.default === "function") {
				imported.default(apiFor(mod.name));
			}
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Package ${mod.name}: its client module failed to load`, e);
		}
	}
}
