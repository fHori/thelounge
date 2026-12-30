import socket from "../socket";
import storage from "../localStorage";
import {loadCollapsedNetworks} from "../helpers/collapseNetwork";
import drafts, {DRAFT_PREFIX, draftKey} from "../drafts";
import {toClientChan, applyReconnectHistory} from "../chan";
import {router, switchToChannel, navigate} from "../router";
import {store} from "../store";
import {oidcLink, oidcLinkCode} from "../oidcFragment";
import {forgetParents} from "../replyParents";
import parseIrcUri from "../helpers/parseIrcUri";
import {networkStyleLoaded} from "../networkStyles";
import {themeLoaded} from "../themeStartup";
import {ClientNetwork, ClientChan} from "../types";
import {SharedNetwork, SharedNetworkChan} from "../../../shared/types/network";

const isWindowVisible = () => document.visibilityState === "visible";

// A channel open in a background tab is not being read,
// the server needs to know before it tells other IRC clients it was
document.addEventListener("visibilitychange", () => {
	if (store.state.isConnected) {
		socket.emit("window:visible", isWindowVisible());
	}
});

// Follow drafts typed in other tabs, unless this tab has edited that channel's text
window.addEventListener("storage", (e) => {
	if (!e.key || !e.key.startsWith(DRAFT_PREFIX)) {
		return;
	}

	for (const network of store.state.networks) {
		for (const chan of network.channels) {
			if (
				draftKey(network.uuid, chan) === e.key &&
				chan.pendingMessage === (e.oldValue || "")
			) {
				chan.pendingMessage = e.newValue || "";
			}
		}
	}
});

socket.on("storage:unavailable", () => store.commit("storageUnavailable", true));

// If we are on an unknown route or still on SignIn component
// then we can open last known channel on server, or Connect window if none
async function openLastChannel(active: number) {
	if (!router.currentRoute?.value?.name || router.currentRoute?.value?.name === "SignIn") {
		const channel = store.getters.findChannel(active);

		if (channel) {
			switchToChannel(channel.channel);
		} else if (store.state.networks.length > 0) {
			// Server is telling us to open a channel that does not exist
			// For example, it can be unset if you first open the page after server start
			switchToChannel(store.state.networks[0].channels[0]);
		} else {
			await navigate("Connect");
		}
	}
}

socket.on("init", async function (data) {
	store.commit("storageUnavailable", !!data.storageUnavailable);
	socket.emit("window:visible", isWindowVisible());
	forgetParents();

	store.commit("networks", mergeNetworkData(data.networks));

	if (Array.isArray(data.bouncers)) {
		store.commit("bouncers", data.bouncers);
	}

	drafts.prune(store.state.networks);
	store.commit("isConnected", true);
	store.commit("currentUserVisibleError", null);

	if (data.token) {
		storage.set("token", data.token);
	}

	if (data.user) {
		storage.set("user", data.user);
	}

	store.commit("username", data.user ?? null);

	if (!store.state.appLoaded) {
		store.commit("appLoaded");

		socket.emit("setting:get");

		try {
			await router.isReady();
		} catch {
			// if the router throws an error, it means the route isn't matched,
			// so we can continue on.
		}

		if (window.g_TheLoungeRemoveLoading) {
			// Keep the loading screen until the theme, and the CSS of the network
			// about to open, are in
			const openId = Number(router.currentRoute.value.params.id) || data.active;
			await Promise.all([
				networkStyleLoaded(store.getters.findChannel(openId)?.network.uuid, 1000),
				// Open the channel behind the loading screen, so its messages are in
				// place too. A link that opens something else is left for below.
				window.location.search || oidcLinkCode || oidcLink.result
					? undefined
					: openLastChannel(data.active),
			]);
			await themeLoaded(2000);
		}

		if (window.g_TheLoungeRemoveLoading) {
			window.g_TheLoungeRemoveLoading();
		}

		// Back from linking the account to single sign-on: finish it over
		// this socket, which only works for the user who started it
		if (oidcLinkCode) {
			const code = oidcLinkCode;
			oidcLink.result = await new Promise<string>((resolve) => {
				socket.once("oidc:link:finish", (reply) => resolve(reply.result));
				// No reply will come
				socket.once("disconnect", () => resolve("expired"));
				socket.emit("oidc:link:finish", {code});
			});
		}

		// Show how linking went
		if (oidcLink.result) {
			await navigate("Account");
			return;
		}

		if (await handleQueryParams()) {
			// If we handled query parameters like irc:// links or just general
			// connect parameters in public mode, then nothing to do here
			return;
		}

		await openLastChannel(data.active);
	}
});

function mergeNetworkData(newNetworks: SharedNetwork[]): ClientNetwork[] {
	const collapsedNetworks = loadCollapsedNetworks();
	const result: ReturnType<typeof mergeNetworkData> = [];

	for (const sharedNet of newNetworks) {
		const currentNetwork = store.getters.findNetwork(sharedNet.uuid);

		// If this network is new, set some default variables and initalize channel variables
		if (!currentNetwork) {
			const newNet: ClientNetwork = {
				...sharedNet,
				channels: sharedNet.channels.map((c) => toClientChan(c, sharedNet.uuid)),
				isJoinChannelShown: false,
				isCollapsed: collapsedNetworks.has(sharedNet.uuid),
			};
			result.push(newNet);
			continue;
		}

		// Merge received network object into existing network object on the client
		// so the object reference stays the same (e.g. for currentChannel state)
		for (const key in sharedNet) {
			if (!Object.prototype.hasOwnProperty.call(sharedNet, key)) {
				continue;
			}

			// Channels require extra care to be merged correctly
			if (key === "channels") {
				currentNetwork.channels = mergeChannelData(
					sharedNet.uuid,
					currentNetwork.channels,
					sharedNet.channels
				);
			} else {
				currentNetwork[key] = sharedNet[key];
			}
		}

		result.push(currentNetwork);
	}

	return result;
}

// The channel state the server owns, copied onto the client's channel on
// reconnect. Messages are merged separately (applyReconnectHistory). A field
// added to SharedNetworkChan has to be listed here, or this doesn't compile.
const serverOwnedFields = Object.keys({
	id: true,
	name: true,
	key: true,
	topic: true,
	firstUnread: true,
	unread: true,
	highlight: true,
	muted: true,
	type: true,
	state: true,
	pinned: true,
	lastActivity: true,
	isOnline: true,
	userAway: true,
	special: true,
	data: true,
	closed: true,
	num_users: true,
	groups: true,
	totalMessages: true,
	historyLoaded: true,
} satisfies Record<Exclude<keyof SharedNetworkChan, "messages" | "historySync">, true>) as Exclude<
	keyof SharedNetworkChan,
	"messages" | "historySync"
>[];

function mergeChannelData(
	networkUuid: string,
	oldChannels: ClientChan[],
	newChannels: SharedNetworkChan[]
): ClientChan[] {
	const result: ReturnType<typeof mergeChannelData> = [];

	for (const newChannel of newChannels) {
		const currentChannel = oldChannels.find((chan) => chan.id === newChannel.id);

		if (!currentChannel) {
			// This is a new channel that was joined while client was disconnected, initialize it
			const current = toClientChan(newChannel, networkUuid);
			// Channel ids change when the server restarts, keep text typed since
			const sameName = oldChannels.find(
				(chan) => draftKey(networkUuid, chan) === draftKey(networkUuid, newChannel)
			);

			if (sameName?.pendingMessage) {
				current.pendingMessage = sameName.pendingMessage;
			}

			result.push(current);
			emitNamesOrMarkUsersOudated(current); // TODO: this should not carry logic like that
			continue;
		}

		// Merge received channel object into existing currentChannel
		// so the object references are exactly the same (e.g. in store.state.activeChannel)

		emitNamesOrMarkUsersOudated(currentChannel); // TODO: this should not carry logic like that

		applyReconnectHistory(currentChannel, newChannel);

		for (const key of serverOwnedFields) {
			// Fields the client never had are left out, as they always were
			if (Object.hasOwn(newChannel, key) && Object.hasOwn(currentChannel, key)) {
				(currentChannel as Record<string, unknown>)[key] = newChannel[key];
			}
		}

		if (!currentChannel.pendingMessage) {
			currentChannel.pendingMessage = drafts.load(networkUuid, currentChannel);
		}

		result.push(currentChannel);
	}

	return result;
}

function emitNamesOrMarkUsersOudated(chan: ClientChan) {
	if (store.state.activeChannel && store.state.activeChannel.channel === chan) {
		// For currently open channel, request the user list straight away
		socket.emit("names", {
			target: chan.id,
		});
		chan.usersOutdated = false;
		return;
	}

	// For all other channels, mark the user list as outdated
	// so an update will be requested whenever user switches to these channels
	chan.usersOutdated = true;
}

async function handleQueryParams() {
	if (!("URLSearchParams" in window)) {
		return false;
	}

	const params = new URLSearchParams(document.location.search);

	if (params.has("uri")) {
		// Set default connection settings from IRC protocol links
		const uri = params.get("uri");
		const queryParams = parseIrcUri(String(uri));
		removeQueryParams();
		await router.push({name: "Connect", query: queryParams});
		return true;
	}

	if (document.body.classList.contains("public") && document.location.search) {
		// Set default connection settings from url params
		const queryParams = Object.fromEntries(params.entries());
		removeQueryParams();
		await router.push({name: "Connect", query: queryParams});
		return true;
	}

	return false;
}

// Remove query parameters from url without reloading the page
function removeQueryParams() {
	const cleanUri = window.location.origin + window.location.pathname + window.location.hash;
	window.history.replaceState(null, "", cleanUri);
}
