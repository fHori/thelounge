import constants from "./constants";

import {createRouter, createWebHashHistory, type RouteParamsRawGeneric} from "vue-router";
import SignIn from "../components/Windows/SignIn.vue";
import Connect from "../components/Windows/Connect.vue";
import SearchResults from "../components/Windows/SearchResults.vue";
import ConversationDetails from "../components/Windows/ConversationDetails.vue";
import Discover from "../components/Windows/Discover.vue";
import RoutedChat from "../components/RoutedChat.vue";
import {hasPackages} from "./helpers/installedPackages";
import {store} from "./store";
import {feature} from "./features";
import {themeWithPage} from "./themeOptions";

import {ClientChan} from "./types";
import {leaveHistorySlice, trimMessages} from "./chan";

// Loaded on first use, and fetched once the page is idle (prefetchWindows)
// so they open at once and also work offline
const Settings = () => import("../components/Windows/Settings.vue");
const Help = () => import("../components/Windows/Help.vue");
const Changelog = () => import("../components/Windows/Changelog.vue");
const NetworkEdit = () => import("../components/Windows/NetworkEdit.vue");
const BouncerNetworkEdit = () => import("../components/Windows/BouncerNetworkEdit.vue");
const BouncerEdit = () => import("../components/Windows/BouncerEdit.vue");
const UserActionEdit = () => import("../components/Windows/UserActionEdit.vue");
const AppearanceSettings = () => import("../components/Settings/Appearance.vue");
const ThemeSettings = () => import("../components/Settings/ThemePage.vue");
const MessageSettings = () => import("../components/Settings/Messages.vue");
const StylesheetSettings = () => import("../components/Settings/Stylesheets.vue");
const InputSettings = () => import("../components/Settings/Input.vue");
const UploadSettings = () => import("../components/Settings/Uploads.vue");
const AccountSettings = () => import("../components/Settings/Account.vue");
const NotificationSettings = () => import("../components/Settings/Notifications.vue");
const HighlightSettings = () => import("../components/Settings/Highlights.vue");
const UserActionSettings = () => import("../components/Settings/UserActions.vue");
const ExperimentalSettings = () => import("../components/Settings/Experimental.vue");
const AccessibilitySettings = () => import("../components/Settings/Accessibility.vue");
const PreviewSettings = () => import("../components/Settings/Previews.vue");
const TrackerSettings = () => import("../components/Settings/Trackers.vue");
const BouncerSettings = () => import("../components/Settings/Bouncers.vue");
const HelpAbout = () => import("../components/Help/About.vue");
const HelpPlugins = () => import("../components/Help/Plugins.vue");
const HelpShortcuts = () => import("../components/Help/Shortcuts.vue");
const HelpGestures = () => import("../components/Help/Gestures.vue");
const HelpAutocompletion = () => import("../components/Help/Autocompletion.vue");
const HelpCommands = () => import("../components/Help/Commands.vue");

const lazyWindows = [
	Settings,
	Help,
	Changelog,
	NetworkEdit,
	AppearanceSettings,
	ThemeSettings,
	MessageSettings,
	StylesheetSettings,
	InputSettings,
	UploadSettings,
	AccountSettings,
	NotificationSettings,
	TrackerSettings,
	BouncerSettings,
	HelpAbout,
	HelpPlugins,
	HelpShortcuts,
	HelpGestures,
	HelpAutocompletion,
	HelpCommands,
];

/** Fetches the lazily loaded windows, for when the page has nothing else to do */
export function prefetchWindows() {
	for (const load of lazyWindows) {
		load().catch(() => {
			// Offline or a new build: loading it on first use tries again
		});
	}
}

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
					name: "Theme",
					path: "theme",
					component: ThemeSettings,
					beforeEnter(to, from, next) {
						if (!themeWithPage(store)) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					name: "Messages",
					path: "messages",
					component: MessageSettings,
				},
				{
					name: "Previews",
					path: "previews",
					component: PreviewSettings,
					beforeEnter(to, from, next) {
						if (!store.state.serverConfiguration?.prefetch) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					name: "Accessibility",
					path: "accessibility",
					component: AccessibilitySettings,
				},
				{
					name: "Stylesheets",
					path: "stylesheets",
					component: StylesheetSettings,
				},
				{
					name: "Input",
					path: "input",
					component: InputSettings,
				},
				{
					name: "Notifications",
					path: "notifications",
					component: NotificationSettings,
				},
				{
					name: "User actions",
					path: "user-actions",
					component: UserActionSettings,
				},
				{
					name: "Highlights",
					path: "highlights",
					component: HighlightSettings,
					beforeEnter(to, from, next) {
						// Public mode keeps no settings on the server, so nothing to highlight with
						if (store.state.serverConfiguration?.public) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					name: "Experimental",
					path: "experimental",
					component: ExperimentalSettings,
					beforeEnter(to, from, next) {
						// Its switches only work through settings kept on the server
						if (store.state.serverConfiguration?.public) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					name: "Uploads",
					path: "uploads",
					component: UploadSettings,
					beforeEnter(to, from, next) {
						if (!store.state.serverConfiguration?.fileUpload) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
				{
					// Its settings moved to Input and typing, Uploads and Account
					path: "general",
					redirect: {name: "Input"},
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
				{
					name: "Bouncers",
					path: "bouncers",
					component: BouncerSettings,
					beforeEnter(to, from, next) {
						if (store.state.serverConfiguration?.public) {
							next({name: "Appearance"});
							return;
						}

						next();
					},
				},
			],
		},
		{
			path: "/help",
			component: Help,
			children: [
				{
					name: "Help",
					path: "",
					component: HelpAbout,
				},
				{
					name: "HelpPlugins",
					path: "plugins",
					component: HelpPlugins,
					beforeEnter(to, from, next) {
						if (!hasPackages()) {
							next({name: "Help"});
							return;
						}

						next();
					},
				},
				{
					name: "HelpShortcuts",
					path: "shortcuts",
					component: HelpShortcuts,
				},
				{
					name: "HelpGestures",
					path: "gestures",
					component: HelpGestures,
				},
				{
					name: "HelpAutocompletion",
					path: "autocompletion",
					component: HelpAutocompletion,
				},
				{
					name: "HelpCommands",
					path: "commands",
					component: HelpCommands,
				},
			],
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
			name: "BouncerAdd",
			path: "/bouncer/new",
			component: BouncerEdit,
		},
		{
			name: "BouncerEdit",
			path: "/bouncer/:uuid",
			component: BouncerEdit,
		},
		{
			name: "UserActionAdd",
			path: "/user-action/new",
			component: UserActionEdit,
		},
		{
			name: "UserActionEdit",
			path: "/user-action/:id",
			component: UserActionEdit,
		},
		{
			name: "BouncerNetworkEdit",
			path: "/edit-bouncer-network/:bouncer/:netId",
			component: BouncerNetworkEdit,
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
		{
			name: "Discover",
			path: "/discover",
			component: Discover,
		},
		{
			name: "ConversationDetails",
			path: "/chan-:id/details",
			component: ConversationDetails,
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

	// Discover asks every network for its channel list, so not with it turned
	// off (a bookmark, or going back after turning it off). At page load the
	// settings already hold the last known value from local storage.
	if (to.name === "Discover" && !feature("discover")) {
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
