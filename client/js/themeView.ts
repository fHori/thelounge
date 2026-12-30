import {reactive, toRaw} from "vue";
import {feature} from "./features";
import {store} from "./store";
import type {ClientChan, ClientNetwork, NetChan} from "./types";
import type {
	ThemeChannel,
	ThemeConversation,
	ThemeNetwork,
	ThemeView,
} from "../../shared/types/theme-view";

/**
 * The read-only side of the client module API. Modules never get the store's
 * own objects: each network and channel has one frozen view whose getters read
 * the store, so reading a field tracks just that field.
 */

const channelViews = new WeakMap<ClientChan, ThemeChannel>();
const networkViews = new WeakMap<ClientNetwork, ThemeNetwork>();

export function channelView(channel: ClientChan): ThemeChannel {
	let view = channelViews.get(toRaw(channel));

	if (!view) {
		channel = reactive(channel);
		view = Object.freeze({
			get id() {
				return channel.id;
			},
			get name() {
				return channel.name;
			},
			get type() {
				return channel.type;
			},
			get topic() {
				return channel.topic;
			},
			get unread() {
				return channel.unread;
			},
			get mentions() {
				return channel.highlight;
			},
			get muted() {
				return channel.muted;
			},
			get memberCount() {
				return channel.users.length;
			},
			get onlineCount() {
				return channel.users.reduce((sum, user) => sum + (user.away ? 0 : 1), 0);
			},
		});
		channelViews.set(toRaw(channel), view);
	}

	return view;
}

export function networkView(network: ClientNetwork): ThemeNetwork {
	let view = networkViews.get(toRaw(network));

	if (!view) {
		network = reactive(network);
		view = Object.freeze({
			get uuid() {
				return network.uuid;
			},
			get name() {
				return network.name;
			},
			get nick() {
				return network.nick;
			},
			get connected() {
				return network.status.connected;
			},
			get lobby() {
				return channelView(network.channels[0]);
			},
			get channels() {
				return Object.freeze(network.channels.map(channelView));
			},
			get mentions() {
				return network.channels.reduce(
					(sum, channel) => sum + (channel.muted ? 0 : channel.highlight),
					0
				);
			},
			get trackers() {
				return Object.freeze(
					(network.trackers || []).map(({id, name, channels}) =>
						Object.freeze({
							id,
							name,
							...(channels ? {channels: Object.freeze([...channels])} : {}),
						})
					)
				);
			},
		});
		networkViews.set(toRaw(network), view);
	}

	return view;
}

export function conversationView(found: NetChan | null | undefined): ThemeConversation | null {
	return found
		? Object.freeze({
				network: networkView(found.network),
				channel: channelView(found.channel),
			})
		: null;
}

export const themeView: ThemeView = Object.freeze({
	get networks() {
		return Object.freeze(store.state.networks.map(networkView));
	},
	get active() {
		return conversationView(store.state.activeChannel);
	},
	get last() {
		return conversationView(store.state.activeChannel ?? store.state.lastActiveChannel);
	},
	get connected() {
		return store.state.isConnected;
	},
	get username() {
		return store.state.username;
	},
	get homeOpen() {
		return feature("homeDms") && store.state.homeOpen;
	},
	get updateAvailable() {
		return Boolean(store.state.serverConfiguration?.isUpdateAvailable);
	},
	get appearance() {
		const {theme, compactSidebar, coloredNicks, statusStyle} = store.state.settings;
		return Object.freeze({
			theme: theme ?? store.state.serverConfiguration?.defaultTheme ?? "default",
			compactSidebar,
			coloredNicks,
			statusStyle,
		});
	},
	network(uuid: string) {
		const network = store.getters.findNetwork(uuid);
		return network ? networkView(network) : null;
	},
	channel(id: number) {
		return conversationView(store.getters.findChannel(id));
	},
});
