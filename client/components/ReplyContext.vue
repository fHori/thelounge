<template>
	<component
		:is="parentInHistory ? 'div' : 'span'"
		:class="[
			'reply-context',
			{
				disabled: !parentInHistory,
				unverified: parentInHistory && unverified,
				tooltipped: !parentInHistory,
				'tooltipped-e': !parentInHistory,
			},
		]"
		:role="parentInHistory ? 'button' : undefined"
		:tabindex="parentInHistory ? 0 : undefined"
		:aria-label="!parentInHistory ? 'Original message not found' : undefined"
		:title="parentInHistory && unverified ? 'Not in loaded messages' : undefined"
		@click="parentInHistory ? $emit('scroll-to-parent') : undefined"
		@keydown.enter.prevent="parentInHistory ? $emit('scroll-to-parent') : undefined"
		@keydown.space.prevent="parentInHistory ? $emit('scroll-to-parent') : undefined"
	>
		<span class="reply-context-icon" aria-hidden="true" />
		<template v-if="nick">
			<span class="reply-context-nick" :data-name="nick" :style="avatarVars">{{ nick }}</span>
			<span v-if="text" class="reply-context-text">{{ text }}</span>
		</template>
		<span v-else class="reply-context-unknown">In reply to a message</span>
	</component>
</template>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import type {ClientMessage, ClientNetwork} from "../js/types";
import {avatarStyle} from "../js/avatars";
import type {ReplyParent} from "../../shared/types/msg";

export default defineComponent({
	name: "ReplyContext",
	props: {
		message: {type: Object as PropType<ClientMessage>, required: true},
		network: {type: Object as PropType<ClientNetwork>, default: undefined},
		parentInHistory: {type: Boolean, required: true},
		// Looked up by the server, for a reply stored without its parent's text
		parent: {type: Object as PropType<ReplyParent | null>, default: null},
		// A typed quote whose message isn't among those loaded
		unverified: {type: Boolean, default: false},
	},
	emits: ["scroll-to-parent"],
	setup(props) {
		const nick = computed(() => props.message.replyToNick ?? props.parent?.nick);
		const text = computed(() =>
			props.message.replyToNick ? props.message.replyToText : props.parent?.text
		);

		// For themes that draw pictures
		const avatarVars = computed(() => avatarStyle(props.network?.uuid, nick.value));

		return {nick, text, avatarVars};
	},
});
</script>
