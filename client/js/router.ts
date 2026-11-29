import constants from "./constants";

import {createRouter, createWebHashHistory, type RouteParamsRawGeneric} from "vue-router";
import SignIn from "../components/Windows/SignIn.vue";
import Connect from "../components/Windows/Connect.vue";
import SearchResults from "../components/Windows/SearchResults.vue";
import RoutedChat from "../components/RoutedChat.vue";
import {store} from "./store";

import {ClientChan} from "./types";
import {leaveHistorySlice, trimMessages} from "./chan";
import {shouldShowGeneralSettings} from "./helpers/settingsTabs";

// Loaded on first use; prefetched once the page is idle so they also work offline
const Settings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Windows/Settings.vue"
	);
const Help = () =>
	import(/* webpackChunkName: "help", webpackPrefetch: true */ "../components/Windows/Help.vue");
const Changelog = () =>
	import(
		/* webpackChunkName: "help", webpackPrefetch: true */ "../components/Windows/Changelog.vue"
	);
const NetworkEdit = () =>
	import(
		/* webpackChunkName: "network-edit", webpackPrefetch: true */ "../components/Windows/NetworkEdit.vue"
	);
const AppearanceSettings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Settings/Appearance.vue"
	);
const GeneralSettings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Settings/General.vue"
	);
const AccountSettings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Settings/Account.vue"
	);
const NotificationSettings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Settings/Notifications.vue"
	);
const TrackerSettings = () =>
	import(
		/* webpackChunkName: "settings", webpackPrefetch: true */ "../components/Settings/Trackers.vue"
	);

const router = createRouter({
	history: createWebHashHistory(),
	routes: [
		{
			name: "SignIn",
			path: "/sign-in",
			component: SignIn,
			beforeEnter(to, from, next) {
				// Prevent navigating to sign-in when already signed in
				if (store.state.appLoaded) {
					next(false);
					return;
				}

				next();
			},
		},
		{
			name: "Connect",
			path: "/connect",
			component: Connect,
			props: (route) => ({queryParams: route.query}),
		},
		{
			path: "/settings",
			component: Settings,
			children: [
				{
					name: "Appearance",
					path: "",
					component: AppearanceSettings,
				},
				{
					name: "Notifications",
					path: "notifications",
					component: NotificationSettings,
				},
				{
					name: "General",
					path: "general",
					component: GeneralSettings,
					beforeEnter(to, from, next) {
						if (!shouldShowGeneralSettings()) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					name: "Account",
					path: "account",
					component: AccountSettings,
					props: true,
				},
				{
					// Appearance used to live here, keep old links working
					path: "appearance",
					redirect: {name: "Appearance"},
				},
				{
					name: "Trackers",
					path: "trackers",
					component: TrackerSettings,
				},
			],
		},
		{
			name: "Help",
			path: "/help",
			component: Help,
		},
		{
			name: "Changelog",
			path: "/changelog",
			component: Changelog,
		},
		{
			name: "NetworkEdit",
			path: "/edit-network/:uuid",
			component: NetworkEdit,
		},
		{
			name: "RoutedChat",
			path: "/chan-:id",
			component: RoutedChat,
		},
		{
			name: "SearchResults",
			path: "/chan-:id/search",
			component: SearchResults,
		},
	],
});

router.beforeEach((to, from, next) => {
	// If user is not yet signed in, wait for appLoaded state to change
	// unless they are trying to open SignIn (which can be triggered in auth.js)
	if (!store.state.appLoaded && to.name !== "SignIn") {
		store.watch(
			(state) => state.appLoaded,
			() => next()
		);

		return;
	}

	next();
});

router.beforeEach((to) => {
	// Disallow navigating to non-existing routes
	if (!to.matched.length) {
		return false;
	}

	// Disallow navigating to invalid channels
	if (to.name === "RoutedChat" && !store.getters.findChannel(Number(to.params.id))) {
		return false;
	}

	// Disallow navigating to invalid networks
	if (to.name === "NetworkEdit" && !store.getters.findNetwork(String(to.params.uuid))) {
		return false;
	}

	return true;
});

router.afterEach((to) => {
	if (store.state.appLoaded) {
		if (window.innerWidth <= constants.mobileViewportPixels) {
			store.commit("sidebarOpen", false);
		}
	}

	if (store.state.activeChannel) {
		const channel = store.state.activeChannel.channel;

		if (to.name !== "RoutedChat") {
			store.commit("activeChannel", undefined);
		}

		// A slice of old history is only kept while staying with the channel
		// (its chat or its search), anywhere else starts from the present again
		if (channel.historySlice && Number(to.params.id) !== channel.id) {
			leaveHistorySlice(channel);
		}

		// When switching out of a channel, mark everything as read
		if (channel.messages?.length > 0) {
			channel.firstUnread = channel.messages[channel.messages.length - 1].id;
		}

		// Moving to another message in the same channel (a jump from the
		// mentions) is not leaving it
		if (to.name !== "RoutedChat" || Number(to.params.id) !== channel.id) {
			trimMessages(channel, 100);
		}
	}
});

async function navigate(
	routeName: string,
	params: RouteParamsRawGeneric = {},
	query: Record<string, string | number> = {}
) {
	if (router.currentRoute.value.name) {
		await router.push({name: routeName, params, query});
	} else {
		// If current route is null, replace the history entry
		// This prevents invalid entries from lingering in history,
		// and then the route guard preventing proper navigation
		await router.replace({name: routeName, params, query}).catch(() => {});
	}
}

function switchToChannel(
	channel: ClientChan,
	focusedMessageId?: number,
	focusedMessageTime?: number
) {
	const query: Record<string, number> = {};

	if (focusedMessageId) {
		query.focused = focusedMessageId;
	}

	if (focusedMessageTime) {
		query.focusedTime = focusedMessageTime;
	}

	void navigate("RoutedChat", {id: channel.id}, query);
}

if ("serviceWorker" in navigator) {
	navigator.serviceWorker.addEventListener("message", (event) => {
		if (event.data && event.data.type === "open") {
			const id = parseInt(event.data.channel.substring(5), 10); // remove "chan-" prefix

			const channelTarget = store.getters.findChannel(id);

			if (channelTarget) {
				switchToChannel(channelTarget.channel);
			}
		}
	});
}

export {router, navigate, switchToChannel};
