import socket from "./socket";
import type {TypedStore} from "./store";
import {applyThemeOptions} from "./themeOptions";
import {setThemeModuleLoading} from "./themeStartup";
import {
	applyThemeColors,
	applyThemeStyleOff,
	parseThemeCustom,
	parseThemeStyleOff,
	supportedThemeColors,
} from "./themeColors";
import {messageSize, previewsPerMessage, saturation} from "../../shared/settings";
import {applyAccessibility} from "./accessibility";
import {applyNetworkStyles} from "./networkStyles";
import {experimentalFeatures, type ExperimentalKey} from "../../shared/experimental";

// The user's colours and switched-off style groups for the current theme
export const applyCurrentThemeColors = (store: TypedStore) => {
	const theme = store.state.settings.theme ?? "";
	applyThemeStyleOff(parseThemeStyleOff(store.state.settings.themeStyleOff)[theme]);
	const info = store.state.serverConfiguration?.themes.find((t) => t.name === theme);
	applyThemeColors(
		supportedThemeColors(
			parseThemeCustom(store.state.settings.themeCustom)[theme],
			info?.customColors
		)
	);
};

// Options and their stylesheets can change the colours the accent is derived from
const applyOptions = (store: TypedStore) =>
	applyThemeOptions(store, () => applyCurrentThemeColors(store));

// The main Custom stylesheet and the active network's own
export const applyCurrentNetworkStyles = (store: TypedStore) => {
	const network = store.state.activeChannel?.network;
	applyNetworkStyles(
		store.state.settings.userStyles ?? "",
		store.state.settings.networkStyles ?? "",
		network ? {uuid: network.uuid, name: network.name} : undefined
	);
};

// The toolbar colour the page loaded with, for themes that don't set one
let initialThemeColor: string | null = null;

const defaultSettingConfig = {
	// Whether a theme can set it for as long as it's selected ("coreSettings")
	themeable: false,
	apply() {},
	default: null,
	sync: null,
};

const defaultConfig = {
	syncSettings: {
		default: true,
		sync: "never",
		apply(store: TypedStore, value: boolean, auto = false) {
			// If applied by settings/applyAll, do not emit to server
			if (value && !auto) {
				socket.emit("setting:get");
			}
		},
	},
	advanced: {
		default: false,
	},
	// Settings > Accessibility (see accessibility.ts)
	messageSize: {
		default: messageSize.default as number,
		apply(store: TypedStore) {
			applyAccessibility(store);
		},
	},
	// "theme", "always" or "hover"
	linkUnderline: {
		default: "theme",
		apply(store: TypedStore) {
			applyAccessibility(store);
		},
	},
	saturation: {
		default: saturation.default as number,
		apply(store: TypedStore) {
			applyAccessibility(store);
		},
	},
	// "device" follows prefers-reduced-motion, "on" always reduces
	reduceMotion: {
		default: "device",
		apply(store: TypedStore) {
			applyAccessibility(store);
		},
	},
	autocomplete: {
		default: true,
	},
	nickPostfix: {
		default: "",
	},
	coloredNicks: {
		themeable: true,
		default: true,
	},
	// Colours people set on IRC, with profile metadata (see nickColor.ts)
	ownNickColors: {
		default: true,
	},
	// Pictures from packages (see avatars.ts)
	// Read by the server too, which fetches the avatars people set on IRC
	showAvatars: {
		default: true,
		sync: "always",
	},
	statusIndicators: {
		default: true,
	},
	// Without away-notify, away state is only read once on join and goes stale;
	// skipping the user list dots there also saves thousands of DOM nodes in big channels
	statusIndicatorsLiveOnly: {
		default: true,
	},
	// "dots": green online, grey away, red offline. "away": nothing for
	// online, a small zzz for away, a quiet ring for offline
	statusStyle: {
		themeable: true,
		default: "dots",
	},
	desktopNotifications: {
		default: false,
		sync: "never",
		apply(store: TypedStore, value: boolean) {
			// Commit a mutation. options can have root: true that allows to commit root mutations in namespaced modules.
			// https://vuex.vuejs.org/api/#store-instance-methods. not typed?
			store.commit("refreshDesktopNotificationState", null, {root: true});

			if ("Notification" in window && value && Notification.permission !== "granted") {
				Notification.requestPermission(() =>
					store.commit("refreshDesktopNotificationState", null, {root: true})
				).catch((e) => {
					// eslint-disable-next-line no-console
					console.error(e);
				});
			}
		},
	},
	highlights: {
		default: "",
		sync: "always",
	},
	highlightExceptions: {
		default: "",
		sync: "always",
	},
	highlightIgnoreNicks: {
		default: "",
		sync: "always",
	},
	awayMessage: {
		default: "",
		sync: "always",
	},
	typing: {
		default: "receive",
	},
	// `backticks` and ``` blocks shown as code
	codeFormatting: {
		default: true,
	},
	// Colours for ``` blocks that name their language
	codeHighlighting: {
		default: true,
	},
	// Also send `code` in IRC monospace, for clients that show it
	codeAsMonospace: {
		default: false,
	},
	// Experimental: lines one person sends in quick succession show as one
	blendLines: {
		default: false,
	},
	links: {
		default: true,
	},
	// Discover: the channel browser over every network, from the sidebar footer
	discoverChannels: {
		default: false,
	},
	// Read by the server when a message arrives, so it syncs even with settings sync off
	previewsPerMessage: {
		default: previewsPerMessage.default,
		sync: "always",
	},
	// Links that get no preview, read by the server so they always sync
	previewBlockDomains: {
		default: "",
		sync: "always",
	},
	previewBlockNicks: {
		default: "",
		sync: "always",
	},
	// Fetch previews for links in history that have none
	historyPreviews: {
		default: true,
	},
	// Play YouTube links in the preview instead of opening YouTube
	youtubePlayer: {
		default: true,
	},
	motd: {
		default: true,
	},
	notification: {
		default: false,
		sync: "never",
	},
	notifyAllMessages: {
		default: false,
		// The server reads it to decide which messages to send push notifications for
		sync: "always",
	},
	showSeconds: {
		default: false,
	},
	use12hClock: {
		default: false,
	},
	statusMessages: {
		default: "condensed",
	},
	theme: {
		default: document.getElementById("theme")?.dataset.serverTheme,
		apply(store: TypedStore, value: string) {
			const themeEl = document.getElementById("theme");
			const themeUrl = `themes/${value}.css`;

			if (!(themeEl instanceof HTMLLinkElement)) {
				throw new Error("theme element is not a link");
			}

			const hrefAttr = themeEl.attributes.getNamedItem("href");

			if (!hrefAttr) {
				throw new Error("theme is missing href attribute");
			}

			// The theme's client module, if any (see themeModules.ts)
			setThemeModuleLoading(import("./themeModules").then((m) => m.loadThemeModule()));

			void store.dispatch("settings/ownByTheme");

			if (hrefAttr.value === themeUrl) {
				applyOptions(store);
				applyCurrentThemeColors(store);
				return;
			}

			hrefAttr.value = themeUrl;
			applyOptions(store);
			// The accent is derived from the theme's colours, so wait for them
			themeEl.addEventListener("load", () => applyCurrentThemeColors(store), {once: true});
			applyCurrentThemeColors(store);

			if (!store.state.serverConfiguration) {
				return;
			}

			const newTheme = store.state.serverConfiguration?.themes.filter(
				(theme) => theme.name === value
			)[0];

			const metaSelector = document.querySelector('meta[name="theme-color"]');

			if (!(metaSelector instanceof HTMLMetaElement)) {
				throw new Error("theme meta element is not a meta element");
			}

			initialThemeColor ??= metaSelector.content;
			metaSelector.content = newTheme?.themeColor || initialThemeColor;
		},
	},
	// Accent and custom colours per theme, JSON (see themeColors.ts)
	themeCustom: {
		default: "",
		apply(store: TypedStore) {
			applyCurrentThemeColors(store);
		},
	},
	// Style groups switched off per theme, JSON (see themeColors.ts)
	themeStyleOff: {
		default: "",
		apply(store: TypedStore) {
			applyCurrentThemeColors(store);
		},
	},
	// The user's choices of optional features, as JSON (see shared/features.ts)
	features: {
		default: "",
	},
	// Options of each theme, as JSON (see shared/themeOptions.ts)
	themeOptions: {
		default: "",
		apply(store: TypedStore) {
			applyOptions(store);
			applyCurrentThemeColors(store);
		},
	},
	media: {
		default: true,
	},
	uploadCanvas: {
		default: true,
	},
	uploadTo: {
		default: "new",
	},
	uploadToken: {
		default: "",
	},
	uploadTTL: {
		default: "",
	},
	uploadTTLCustom: {
		default: "",
	},
	uploadURL: {
		default: "",
	},
	userStyles: {
		default: "",
		apply(store: TypedStore) {
			applyCurrentNetworkStyles(store);
		},
	},
	// Nick menu entries, JSON (see userActions.ts)
	userActions: {
		default: "",
		sync: "always",
	},
	// Custom CSS per network, JSON keyed by network uuid (see networkStyles.ts)
	networkStyles: {
		default: "",
		apply(store: TypedStore) {
			applyCurrentNetworkStyles(store);
		},
	},
	searchEnabled: {
		default: false,
		// Set by the server from whether it keeps searchable logs, not a preference
		sync: "server",
	},
	jumpToEnabled: {
		themeable: true,
		default: true,
	},
	filterDmsEnabled: {
		themeable: true,
		default: true,
	},
	showAllDMs: {
		themeable: true,
		default: false,
	},
	// recent, name or unread
	dmSort: {
		default: "recent",
	},
	showInputNick: {
		themeable: true,
		default: true,
	},
	disableMutedUnread: {
		themeable: true,
		default: false,
	},
	compactSidebar: {
		themeable: true,
		default: false,
	},
	// Named, collapsible groups of channels per network, off by default
	channelCategoriesEnabled: {
		default: false,
	},
	// JSON keyed by network uuid (see shared/channelCategories.ts)
	channelCategories: {
		default: "",
	},
	beautifyBridgedMessages: {
		default: true,
	},
	bridgedMessageNicksStyle: {
		default: "parentheses",
	},
	enhancedUserListEnabled: {
		themeable: true,
		default: true,
	},
	enhancedContextMenuEnabled: {
		themeable: true,
		default: true,
	},
	enableRainbowHotkey: {
		default: true,
	},
	enableReplyToMessage: {
		default: true,
	},
	// "threaded": +reply tag where the server has it; "quote": always quote
	replyStyle: {
		default: "threaded",
	},
	replyToMessagePlainText: {
		default: false,
	},
	// Pickers in the message box, off by default
	emojiPicker: {
		default: false,
	},
	gifPicker: {
		default: false,
	},
	// Stickers tab in the picker, from a provider that has stickers
	stickerPicker: {
		default: false,
	},
	// "" for the server's default (see serverConfiguration.gifs)
	gifProvider: {
		default: "",
	},
	// Sends the provider's WebP version of a GIF or sticker when it's smaller
	gifWebp: {
		default: false,
	},
	// Picked GIFs go to the user's file host first, and that link is sent
	gifRehost: {
		default: false,
	},
	// "auto": one button on phones, one each on wider screens
	pickerButtons: {
		default: "auto",
	},
	// Trackers the user added or changed, as JSON (see shared/trackers.ts)
	userTrackers: {
		default: "",
	},
};

// Off by default, and synced: server code reads them
const experimentalConfig = Object.fromEntries(
	experimentalFeatures.map((feature) => [feature.key, {default: false, sync: "always"}])
);

export const config = normalizeConfig({...defaultConfig, ...experimentalConfig});

export function createState() {
	const state = {};

	for (const settingName in config) {
		state[settingName] = config[settingName].default;
	}

	return state;
}

function normalizeConfig(obj: Record<string, Record<string, unknown>>) {
	const newConfig: Partial<typeof defaultConfig> = {};

	for (const settingName in obj) {
		newConfig[settingName] = {...defaultSettingConfig, ...obj[settingName]};
	}

	return newConfig as typeof defaultConfig;
}

// flatten to type of default
export type SettingsState = {
	[key in keyof typeof defaultConfig]: (typeof defaultConfig)[key]["default"];
} & {[key in ExperimentalKey]?: boolean};
