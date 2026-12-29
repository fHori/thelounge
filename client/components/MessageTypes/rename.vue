<template>
	<span class="content">
		<template v-if="message.from && message.from.nick"
			><Username :user="message.from" /> renamed the channel</template
		><template v-else>The channel was renamed</template> from {{ oldName }} to {{ newName
		}}<template v-if="message.text">
			(<ParsedMessage :network="network" :message="message" />)</template
		>
	</span>
</template>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import type {ClientMessage, ClientNetwork} from "../../js/types";
import ParsedMessage from "../ParsedMessage.vue";
import Username from "../Username.vue";

export default defineComponent({
	name: "MessageTypeRename",
	components: {
		ParsedMessage,
		Username,
	},
	props: {
		network: {
			type: Object as PropType<ClientNetwork>,
			required: true,
		},
		message: {
			type: Object as PropType<ClientMessage>,
			required: true,
		},
	},
	setup(props) {
		const oldName = computed(() => props.message.params?.[0] ?? "");
		const newName = computed(() => props.message.params?.[1] ?? "");

		return {oldName, newName};
	},
});
</script>
