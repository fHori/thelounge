<template>
	<!-- TODO: move closed style to it's own class -->
	<div
		v-if="isChannelVisible"
		ref="element"
		:class="[
			'channel-list-item',
			{active: active},
			{'parted-channel': channel.type === 'channel' && channel.state === 0},
			{'has-draft': channel.pendingMessage},
			{'has-unread': channel.unread},
			{'has-highlight': channel.highlight},
			{
				'not-secure':
					channel.type === 'lobby' && network.status.connected && !network.status.secure,
			},
			{'not-connected': channel.type === 'lobby' && !network.status.connected},
			{'is-muted': channel.muted},
		]"
		:aria-label="getAriaLabel()"
		:title="channel.name"
		:data-name="channel.name"
		:data-type="channel.type"
		:data-mentions="networkMentions"
		:data-theme-network-lobby="channel.type === 'lobby' ? network.uuid : undefined"
		:aria-controls="'#chan-' + channel.id"
		:aria-selected="active"
		:style="[channel.closed ? {transition: 'none', opacity: 0.4} : undefined, avatarVars]"
		role="tab"
		@click="click"
		@contextmenu.prevent="openContextMenu"
	>
		<slot :network="network" :channel="channel" />
	</div>
</template>

<script lang="ts">
import eventbus from "../js/eventbus";
import {ChanType} from "../../shared/types/chan";
import isChannelCollapsed from "../js/helpers/isChannelCollapsed";
import {ClientNetwork, ClientChan} from "../js/types";
import {computed, defineComponent, PropType} from "vue";
import {switchToChannel} from "../js/router";
import {avatarStyle} from "../js/avatars";
import roundBadgeNumber from "../js/helpers/roundBadgeNumber";

export default defineComponent({
	name: "ChannelWrapper",
	props: {
		network: {
			type: Object as PropType<ClientNetwork>,
			required: true,
		},
		channel: {
			type: Object as PropType<ClientChan>,
			required: true,
		},
		active: Boolean,
		isFiltering: Boolean,
	},
	setup(props) {
		const isChannelVisible = computed(
			() => props.isFiltering || !isChannelCollapsed(props.network, props.channel)
		);

		const avatarVars = computed(() =>
			props.channel.type === ChanType.QUERY
				? avatarStyle(props.network.uuid, props.channel.name)
				: undefined
		);

		// On a network's lobby: mentions across all its channels, for themes
		// that show networks as icons (data-mentions)
		const networkMentions = computed(() => {
			if (props.channel.type !== ChanType.LOBBY) {
				return undefined;
			}

			const total = props.network.channels.reduce(
				(sum, chan) => sum + (chan.muted ? 0 : chan.highlight),
				0
			);
			return total ? roundBadgeNumber(total) : undefined;
		});

		const getAriaLabel = () => {
			const extra: string[] = [];
			const type = props.channel.type;

			if (props.channel.unread > 0) {
				if (props.channel.unread > 1) {
					extra.push(`${props.channel.unread} unread messages`);
				} else {
					extra.push(`${props.channel.unread} unread message`);
				}
			}

			if (props.channel.highlight > 0) {
				if (props.channel.highlight > 1) {
					extra.push(`${props.channel.highlight} mentions`);
				} else {
					extra.push(`${props.channel.highlight} mention`);
				}
			}

			// Readable names instead of the internal types ("query", "lobby")
			const what =
				type === ChanType.QUERY
					? `Direct message with ${props.channel.name}`
					: type === ChanType.LOBBY
						? `Network ${props.channel.name}`
						: props.channel.name;

			return extra.length ? `${what} (${extra.join(", ")})` : what;
		};

		const click = () => {
			if (props.isFiltering) {
				return;
			}

			switchToChannel(props.channel);
		};

		const openContextMenu = (event: MouseEvent) => {
			eventbus.emit("contextmenu:channel", {
				event: event,
				channel: props.channel,
				network: props.network,
			});
		};

		return {
			avatarVars,
			isChannelVisible,
			networkMentions,
			getAriaLabel,
			click,
			openContextMenu,
		};
	},
});
</script>
