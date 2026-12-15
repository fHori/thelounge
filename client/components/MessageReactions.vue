<template>
	<div v-if="entries.length" class="reactions">
		<button
			v-for="entry in entries"
			:key="entry.reaction"
			type="button"
			:class="['reaction', {reacted: entry.reacted}]"
			:disabled="!clickable"
			:aria-pressed="entry.reacted ? 'true' : 'false'"
			:title="entry.nicks.join(', ')"
			@click.stop="toggle(entry.reaction)"
		>
			<span class="reaction-emoji">{{ entry.reaction }}</span>
			<span class="reaction-count">{{ entry.nicks.length }}</span>
		</button>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import {useStore} from "../js/store";
import {canReact, reactionsOf, toggleReaction} from "../js/reactions";
import {hasReacted} from "../../shared/reactions";
import type {ClientChan, ClientMessage, ClientNetwork} from "../js/types";

export default defineComponent({
	name: "MessageReactions",
	props: {
		message: {type: Object as PropType<ClientMessage>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: false},
		network: {type: Object as PropType<ClientNetwork>, required: true},
	},
	setup(props) {
		const store = useStore();
		const enabled = computed(() => store.state.settings.experimentalReactions === true);

		const entries = computed(() => {
			if (!enabled.value) {
				return [];
			}

			const reactions = reactionsOf(props.channel?.id, props.message) ?? {};

			return Object.entries(reactions)
				.filter(([, nicks]) => nicks.length > 0)
				.map(([reaction, nicks]) => ({
					reaction,
					nicks,
					reacted: hasReacted(reactions, reaction, props.network.nick),
				}));
		});

		const clickable = computed(() =>
			canReact(enabled.value, props.network, props.channel, props.message)
		);

		const toggle = (reaction: string) => {
			if (clickable.value && props.channel && props.message.msgid) {
				toggleReaction(props.network, props.channel, props.message.msgid, reaction);
			}
		};

		return {entries, clickable, toggle};
	},
});
</script>
