<template>
	<span
		v-if="relayedBy"
		class="msg-relayed tooltipped tooltipped-n tooltipped-no-touch"
		:aria-label="`Relayed by ${relayedBy}`"
		>relay</span
	><span v-if="channelContext" class="msg-channel-context"
		>via <InlineChannel :channel="channelContext">{{ channelContext }}</InlineChannel></span
	>
</template>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import {useStore} from "../js/store";
import InlineChannel from "./InlineChannel.vue";
import type {ClientMessage, ClientNetwork} from "../js/types";

// Small marks before a message's text: relayed by a bridge
// (draft/relaymsg), and the channel a private message was sent from
// (+draft/channel-context)
export default defineComponent({
	name: "MessageBadges",
	components: {InlineChannel},
	props: {
		message: {type: Object as PropType<ClientMessage>, required: true},
		network: {type: Object as PropType<ClientNetwork>, required: true},
	},
	setup(props) {
		const store = useStore();

		const relayedBy = computed(() =>
			store.state.settings.experimentalRelaymsg === true ? props.message.relayedBy : undefined
		);

		const channelContext = computed(() =>
			store.state.settings.experimentalChannelContext === true
				? props.message.channelContext
				: undefined
		);

		return {relayedBy, channelContext};
	},
});
</script>
