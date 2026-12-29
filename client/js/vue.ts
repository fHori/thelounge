import "./oidcFragment"; // must run before the router reads the URL
import constants from "./constants";

import "../css/style.css";
import {createApp} from "vue";
import {store, CallableGetters, key} from "./store";
import App from "../components/App.vue";
import storage from "./localStorage";
import {router, prefetchWindows} from "./router";
import {prefetchEmojiMap} from "./autocompletion";
import socket from "./socket";
import "./socket-events"; // this sets up all socket event listeners, do not remove
import eventbus from "./eventbus";

import "./webpush";
import "./keybinds";
import {LoungeWindow} from "./types";
import {applyCurrentNetworkStyles, applyCurrentThemeColors} from "./settings";
import {watchRemoteStyles} from "./remoteStyles";

const favicon = document.getElementById("favicon");
const faviconNormal = favicon?.getAttribute("href") || "";
const faviconAlerted = favicon?.dataset.other || "";

// Safari, and every browser on iOS: see #chat .msg in style.css
if (navigator.vendor === "Apple Computer, Inc.") {
	document.documentElement.classList.add("webkit");
}

export const VueApp = createApp(App);

VueApp.use(router);
VueApp.use(store, key);

// The other settings wait for the server, but the theme is already showing
// (loading-error-handlers.js), so its colours go on now, and again once it has loaded
document.documentElement.style.removeProperty("--logo-accent-color");
applyCurrentThemeColors(store);
document
	.getElementById("theme")
	?.addEventListener("load", () => applyCurrentThemeColors(store), {once: true});

// Start loading every network's stylesheet while the loading screen is up
applyCurrentNetworkStyles(store);

VueApp.mount("#app");
socket.open();

// What loads on first use (other windows, the emoji map), fetched once the
// page has settled so it opens at once and works offline. Vite, unlike
// webpack, has no prefetch hint for this.
window.addEventListener(
	"load",
	() => {
		const prefetch = () => {
			prefetchWindows();
			prefetchEmojiMap();
			watchRemoteStyles();
		};

		if ("requestIdleCallback" in window) {
			window.requestIdleCallback(prefetch, {timeout: 10000});
		} else {
			setTimeout(prefetch, 3000);
		}
	},
	{once: true}
);

// The active network's stylesheet and data-network, swapped before the new
// channel renders. Renaming a network updates data-network too.
store.watch(
	(state) => {
		const network = state.activeChannel?.network;
		return network ? `${network.uuid}\n${network.name}` : "";
	},
	() => applyCurrentNetworkStyles(store)
);

store.watch(
	(state) => state.sidebarOpen,
	(sidebarOpen) => {
		if (window.innerWidth > constants.mobileViewportPixels) {
			storage.set("thelounge.state.sidebar", sidebarOpen.toString());
			eventbus.emit("resize");
		}
	}
);

store.watch(
	(state) => state.userlistOpen,
	(userlistOpen) => {
		storage.set("thelounge.state.userlist", userlistOpen.toString());
		eventbus.emit("resize");
	}
);

store.watch(
	(_, getters: CallableGetters) => getters.title,
	(title) => {
		document.title = title;
	}
);

// Toggles the favicon to red when there are unread notifications
store.watch(
	(_, getters: CallableGetters) => getters.highlightCount,
	(highlightCount) => {
		favicon?.setAttribute("href", highlightCount > 0 ? faviconAlerted : faviconNormal);

		const nav: LoungeWindow["navigator"] = window.navigator;

		if (nav.setAppBadge) {
			if (highlightCount > 0) {
				nav.setAppBadge(highlightCount).catch(() => {});
			} else {
				if (nav.clearAppBadge) {
					nav.clearAppBadge().catch(() => {});
				}
			}
		}
	}
);

VueApp.config.errorHandler = function (e) {
	if (e instanceof Error) {
		store.commit("currentUserVisibleError", `Vue error: ${e.message}`);
	} else {
		store.commit("currentUserVisibleError", `Vue error: ${String(e)}`);
	}

	// eslint-disable-next-line no-console
	console.error(e);
};
