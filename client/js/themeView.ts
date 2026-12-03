import {computed} from "vue";
import {store} from "./store";
import type {ClientChan, ClientNetwork} from "./types";
import type {ThemeChannel, ThemeNetwork, ThemeView} from "../../shared/types/theme-view";

function channelView(channel: ClientChan): ThemeChannel {
	return Object.freeze({
		id: channel.id,
		name: channel.name,
		type: channel.type,
		unread: channel.unread,
		mentions: channel.highlight,
		muted: channel.muted,
	});
}

function networkView(network: ClientNetwork): ThemeNetwork {
	const channels = network.channels.map(channelView);

	return Object.freeze({
		uuid: network.uuid,
		name: network.name,
		nick: network.nick,
		connected: network.status.connected,
		channels: Object.freeze(channels),
		mentions: channels.reduce(
			(sum, channel) => sum + (channel.muted ? 0 : channel.mentions),
			0
		),
	});
}

const networks = computed(() => Object.freeze(store.state.networks.map(networkView)));
const active = computed(() => {
	const activeChannel = store.state.activeChannel;

	return activeChannel
		? Object.freeze({
				networkId: activeChannel.network.uuid,
				channel: channelView(activeChannel.channel),
			})
		: null;
});

export const themeView: ThemeView = Object.freeze({
	get networks() {
		return networks.value;
	},
	get active() {
		return active.value;
	},
	get lastNetworkId() {
		return store.state.lastActiveChannel?.network.uuid ?? null;
	},
	get connected() {
		return store.state.isConnected;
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
});
