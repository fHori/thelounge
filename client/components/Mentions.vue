<template>
	<div
		v-if="isOpen"
		id="mentions-popup-container"
		@click="containerClick"
		@contextmenu="containerClick"
	>
		<div class="mentions-popup">
			<div class="mentions-popup-title">
				Recent mentions
				<button
					v-if="resolvedMessages.length"
					class="btn dismiss-all-mentions"
					@click="dismissAllMentions()"
				>
					Dismiss all
				</button>
			</div>
			<template v-if="resolvedMessages.length === 0">
				<div
					v-if="isLoading"
					class="mentions-loading"
					role="status"
					aria-label="Loading mentions"
				>
					<div v-for="i in 3" :key="i">
						<span class="loading-block" />
						<span class="loading-block" />
					</div>
				</div>
				<p v-else>You have no recent mentions.</p>
			</template>
			<template v-for="message in resolvedMessages" v-else :key="message.msgId">
				<div :class="['msg', message.type]">
					<div class="mentions-info">
						<div>
							<span class="from">
								<Username
									:user="message.from"
									:network="message.channel?.network ?? null"
									:channel="message.channel?.channel ?? null"
								/>
								<template v-if="message.channel">
									in {{ message.channel.channel.name }} on
									{{ message.channel.network.name }}
								</template>
								<template v-else> in unknown channel </template> </span
							>{{ ` ` }}
							<span :title="message.localetime" class="time">
								{{ messageTime(message.time.toString()) }}
							</span>
						</div>
						<div>
							<span
								class="close-tooltip tooltipped tooltipped-w"
								aria-label="Dismiss this mention"
							>
								<button
									class="msg-dismiss"
									aria-label="Dismiss this mention"
									@click="dismissMention(message)"
								></button>
							</span>
						</div>
					</div>
					<div
						class="content"
						dir="auto"
						:data-jump-to="store.state.settings.searchEnabled || undefined"
						@click="jumpToMention(message)"
					>
						<ParsedMessage :message="message as any" />
					</div>
				</div>
			</template>
		</div>
	</div>
</template>

<style>
#mentions-popup-container {
	z-index: 8;
}

.mentions-loading > div {
	padding: 8px 0;
}

.mentions-loading .loading-block {
	width: 80%;
	height: 0.9em;
	margin: 6px 0;
}

.mentions-loading .loading-block:first-child {
	width: 35%;
}

.mentions-popup {
	background-color: var(--window-bg-color);
	position: absolute;
	width: 400px;
	right: 80px;
	top: 55px;
	max-height: 400px;
	overflow-y: auto;
	z-index: 2;
	padding: 10px;
}

.mentions-popup > .mentions-popup-title {
	display: flex;
	justify-content: space-between;
	margin-bottom: 10px;
	font-size: 20px;
}

.mentions-popup .mentions-info {
	display: flex;
	justify-content: space-between;
}

.mentions-popup .msg {
	margin-bottom: 15px;
	user-select: text;
}

.mentions-popup .msg:last-child {
	margin-bottom: 0;
}

.mentions-popup .msg .content {
	background-color: var(--highlight-bg-color);
	border-radius: calc(var(--border-radius) + 2px);
	padding: 6px;

	margin-top: 2px;
	word-wrap: break-word;
	word-break: break-word; /* Webkit-specific */
	cursor: pointer;

	&[data-jump-to]:hover {
		/** WIP */
		color: var(--highlight-bg-color);
		background-color: var(--highlight-border-color);
	}
}

.mentions-popup .msg-dismiss::before {
	font-size: 20px;
	font-weight: normal;
	display: inline-block;
	line-height: 16px;
	text-align: center;
	content: "×";
}

.mentions-popup .msg-dismiss:hover {
	color: var(--link-color);
}

.mentions-popup .dismiss-all-mentions {
	margin: 0;
	padding: 4px 6px;
}

@media (min-height: 500px) {
	.mentions-popup {
		max-height: 60vh;
	}
}

@media (max-width: 768px) {
	.mentions-popup {
		border-radius: 0;
		border: 0;
		box-shadow: none;
		width: 100%;
		max-height: none;
		right: 0;
		left: 0;
		bottom: 0;
		top: 45px; /* header height */
	}
}
</style>

<script lang="ts">
import Username from "./Username.vue";
import ParsedMessage from "./ParsedMessage.vue";
import socket from "../js/socket";
import {useConnectionBack} from "../js/hooks/use-connection-lost";
import eventbus from "../js/eventbus";
import localetime from "../js/helpers/localetime";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {computed, watch, defineComponent, ref, onMounted, onUnmounted} from "vue";
import {useStore} from "../js/store";
import {switchToChannel} from "../js/router";
import type {SharedMention} from "../../shared/types/mention";
import type {NetChan} from "../js/types";

type MentionWithContext = SharedMention & {
	localetime: string;
	channel: NetChan | null;
};

dayjs.extend(relativeTime);

export default defineComponent({
	name: "Mentions",
	components: {
		Username,
		ParsedMessage,
	},
	setup() {
		const store = useStore();
		const isOpen = ref(false);
		const isLoading = ref(false);
		// Newest first, with their channels. Copies: writing into the
		// mentions in the store from here would run this again.
		const resolvedMessages = computed(() => {
			const channels = new Map<number, MentionWithContext["channel"]>();
			const resolved: MentionWithContext[] = [];

			for (let i = store.state.mentions.length - 1; i >= 0; i--) {
				const mention = store.state.mentions[i];

				if (!channels.has(mention.chanId)) {
					channels.set(mention.chanId, store.getters.findChannel(mention.chanId));
				}

				const channel = channels.get(mention.chanId) ?? null;

				if (!channel?.channel.muted) {
					resolved.push({...mention, localetime: localetime(mention.time), channel});
				}
			}

			return resolved;
		});

		watch(
			() => store.state.mentions,
			() => {
				isLoading.value = false;
			}
		);

		useConnectionBack(() => {
			if (isLoading.value) {
				socket.emit("mentions:get");
			}
		});

		const messageTime = (time: string) => {
			return dayjs(time).fromNow();
		};

		const dismissMention = (message: MentionWithContext) => {
			store.state.mentions.splice(
				store.state.mentions.findIndex((m) => m.msgId === message.msgId),
				1
			);

			socket.emit("mentions:dismiss", message.msgId);
		};

		const dismissAllMentions = () => {
			store.state.mentions = [];
			socket.emit("mentions:dismiss_all");
		};

		const jumpToMention = (message: MentionWithContext) => {
			if (!store.state.settings.searchEnabled || !message.channel) {
				return;
			}

			// Navigate to the channel with the focused message. With its time
			// the message list can fetch it from storage when it isn't loaded.
			switchToChannel(
				message.channel.channel,
				message.msgId,
				new Date(message.time).getTime()
			);

			// Close the popup
			isOpen.value = false;
		};

		const containerClick = (event: Event) => {
			if (event.currentTarget === event.target) {
				isOpen.value = false;
			}
		};

		const togglePopup = () => {
			isOpen.value = !isOpen.value;

			if (isOpen.value) {
				isLoading.value = true;
				socket.emit("mentions:get");
			}
		};

		const closePopup = () => {
			isOpen.value = false;
		};

		onMounted(() => {
			eventbus.on("mentions:toggle", togglePopup);
			eventbus.on("escapekey", closePopup);
		});

		onUnmounted(() => {
			eventbus.off("mentions:toggle", togglePopup);
			eventbus.off("escapekey", closePopup);
		});

		return {
			store,
			isOpen,
			isLoading,
			resolvedMessages,
			messageTime,
			dismissMention,
			dismissAllMentions,
			jumpToMention,
			containerClick,
		};
	},
});
</script>
