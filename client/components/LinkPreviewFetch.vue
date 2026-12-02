<template>
	<button
		v-if="channel && store.state.serverConfiguration?.prefetch"
		class="toggle-button toggle-preview"
		aria-label="Load preview"
		@click="onClick"
	/>
</template>

<script lang="ts">
import {defineComponent, inject, PropType, Ref} from "vue";
import socket from "../js/socket";
import {useStore} from "../js/store";
import {ClientChan, ClientMessage} from "../js/types";

/**
 * The arrow on a link that has no preview, such as one in history from before
 * the server last started. Clicking it asks the server for the preview.
 */
export default defineComponent({
	name: "LinkPreviewFetch",
	props: {
		link: {type: String, required: true},
		message: {type: Object as PropType<ClientMessage>, required: true},
	},
	setup(props) {
		const store = useStore();
		// Only set inside a channel's message list, not in search results
		const channel = inject<Ref<ClientChan> | null>("messageListChannel", null);

		const onClick = () => {
			if (!channel) {
				return;
			}

			// Stands in until the server answers, which hides this arrow
			props.message.previews?.push({
				type: "loading",
				head: "",
				body: "",
				thumb: "",
				size: -1,
				link: props.link,
				shown: true,
			});

			socket.emit("msg:preview:fetch", {
				target: channel.value.id,
				msgId: props.message.id,
				time: new Date(props.message.time).getTime(),
				link: props.link,
			});
		};

		return {store, channel, onClick};
	},
});
</script>
