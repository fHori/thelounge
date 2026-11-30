import socket from "./socket";
import type {TypedStore} from "./store";
import {applyThemeOptions} from "./themeOptions";

const defaultSettingConfig = {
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
	autocomplete: {
		default: true,
	},
	nickPostfix: {
		default: "",
	},
	coloredNicks: {
		default: true,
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
		apply(store: TypedStore, value: string, auto = false) {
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
			void import("./themeModules").then((m) => m.loadThemeModule(!auto));

			if (hrefAttr.value === themeUrl) {
				applyThemeOptions(store);
				return;
			}

			hrefAttr.value = themeUrl;
			applyThemeOptions(store);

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

			if (metaSelector) {
				const themeColor = newTheme.themeColor || metaSelector.content;
				metaSelector.content = themeColor;
			}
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
			applyThemeOptions(store);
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
		apply(store: TypedStore, value: string) {
			if (!/[?&]nocss/.test(window.location.search)) {
				const element = document.getElementById("user-specified-css");

				if (element) {
					element.innerHTML = value;
				}
			}
		},
	},
	searchEnabled: {
		default: false,
		// Set by the server from whether it keeps searchable logs, not a preference
		sync: "server",
	},
	jumpToEnabled: {
		default: true,
	},
	filterDmsEnabled: {
		default: true,
	},
	showAllDMs: {
		default: false,
	},
	showInputNick: {
		default: true,
	},
	disableMutedUnread: {
		default: false,
	},
	compactSidebar: {
		default: false,
	},
	beautifyBridgedMessages: {
		default: true,
	},
	bridgedMessageNicksStyle: {
		default: "parentheses",
	},
	enhancedUserListEnabled: {
		default: true,
	},
	enhancedContextMenuEnabled: {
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
	// Trackers the user added or changed, as JSON (see shared/trackers.ts)
	userTrackers: {
		default: "",
	},
};

export const config = normalizeConfig(defaultConfig);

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
};
