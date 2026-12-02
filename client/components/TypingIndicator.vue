<template>
	<div class="typing-indicator">
		<template v-if="typing">
			<span class="typing-dots"><span /><span /><span /></span>
			<span v-if="typing.several">Several people are typing...</span>
			<span v-else
				><template v-for="(nick, i) in typing.nicks" :key="nick"
					>{{ separator(i, typing.nicks.length) }}<strong>{{ nick }}</strong></template
				>
				{{ typing.nicks.length === 1 ? "is" : "are" }} typing...</span
			>
		</template>
	</div>
</template>

<style>
.typing-indicator {
	/* Starts where the input's text does, like Discord's, so it reads as
	   part of the message box: the form's padding plus the input's margin.
	   Themes that move the form set this to match. */
	--typing-text-left: 11px;

	flex: 0 0 auto;

	/* Always takes its height so the messages don't move when someone
	   starts typing */
	padding: 2px 10px 2px var(--typing-text-left);
	font-size: 0.65em;
	line-height: 1.2;
	min-height: calc(1.2em + 4px);
	background: var(--window-bg-color);
	color: var(--body-color-muted);
	display: flex;
	align-items: center;
	gap: 4px;
}

.typing-indicator strong {
	font-weight: bold;
	color: var(--body-color);
}

.typing-dots {
	display: inline-flex;
	gap: 2px;
	align-items: center;

	span {
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: var(--body-color-muted);
		animation: typing-bounce 1.4s infinite ease-in-out both;
	}

	/* Stagger the dots animation */
	span:nth-child(1) {
		animation-delay: -0.32s;
	}

	span:nth-child(2) {
		animation-delay: -0.16s;
	}
}

@keyframes typing-bounce {
	0%,
	80%,
	100% {
		transform: scale(0.6);
		opacity: 0.4;
	}

	40% {
		transform: scale(1);
		opacity: 1;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import type {ClientChan} from "../js/types";
import {useStore} from "../js/store";

export default defineComponent({
	name: "TypingIndicator",
	props: {
		channel: {type: Object as PropType<ClientChan>, required: true},
	},
	setup(props) {
		const store = useStore();

		// Discord's wording: up to three names, then "several people"
		const typing = computed(() => {
			if (store.state.settings.typing === "off") {
				return null;
			}

			const nicks = props.channel.typingNicks;

			if (nicks.length === 0) {
				return null;
			}

			return nicks.length > 3 ? {several: true, nicks: []} : {several: false, nicks};
		});

		const separator = (i: number, count: number) => {
			if (i === 0) {
				return "";
			}

			return i === count - 1 ? " and " : ", ";
		};

		return {typing, separator};
	},
});
</script>
