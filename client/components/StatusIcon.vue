<template>
	<div
		v-if="!(awayStyle && status === 'online')"
		:class="[
			'status-icon',
			longLabel ? null : ['tooltipped tooltipped-no-touch', tooltipDirClass],
			{'status-style-away': awayStyle},
		]"
		:data-tooltip="longLabel ? undefined : label"
		:title="longLabel ? label : undefined"
		role="img"
		:aria-label="label"
		@mouseenter="startHover"
		@mouseleave="endHover"
	>
		<span
			v-if="awayStyle && status === 'away'"
			class="status-zzz"
			aria-hidden="true"
			translate="no"
			><i>z</i><i>z</i><i>z</i></span
		>
		<span v-else :class="`status-${status}`" />
	</div>
</template>

<style>
.status-icon {
	width: 16px;
	height: 16px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	margin-left: 4px;
	z-index: 0;
}

.status-icon > span::after {
	content: "";
	width: 8px;
	height: 8px;
	border-radius: 50%;
	display: inline-block;
}

.status-icon > .status-online::after {
	background-color: var(--success-color);
}

.status-icon > .status-offline::after {
	background-color: #ff4136;
}

.status-icon > .status-away::after {
	background-color: gray;
}

/* The "zzz when away" style */
.status-style-away > .status-offline::after {
	background: none;
	box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--body-color) 40%, transparent);
}

.status-zzz {
	display: inline-flex;
	align-items: flex-end;
	height: 12px;
	color: var(--body-color-muted);
	font: italic 700 9px/1 sans-serif;
	letter-spacing: -0.5px;
}

.status-zzz i {
	font-style: inherit;
}

.status-zzz i:nth-child(2) {
	font-size: 7px;
	transform: translateY(-3px);
}

.status-zzz i:nth-child(3) {
	font-size: 6px;
	transform: translateY(-6px);
}
</style>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, PropType} from "vue";
import {awayLabel} from "../js/helpers/awayMessage";
import {useStore} from "../js/store";

export default defineComponent({
	name: "StatusIcon",
	props: {
		online: Boolean,
		away: Boolean,
		awayMessage: String as PropType<string | null>,
		tooltipDir: String as PropType<"n" | "s" | "e" | "w">,
	},
	emits: ["hover"],
	setup(props, {emit}) {
		const store = useStore();
		const awayStyle = computed(() => store.state.settings.statusStyle === "away");

		const tooltipDirClass = computed(
			() => `tooltipped-${props.tooltipDir ? props.tooltipDir : "w"}`
		);

		const status = computed(() => (props.away ? "away" : props.online ? "online" : "offline"));

		const label = computed(() => {
			if (status.value === "away") {
				return awayLabel(props.awayMessage);
			}

			return status.value === "online" ? "Online" : "Offline";
		});

		// The user list would cut off a wide tooltip, but not the browser's own
		const longLabel = computed(() => label.value.length > 22);

		// Not for a pointer that's only passing over
		let hoverTimer: ReturnType<typeof setTimeout> | undefined;
		const endHover = () => clearTimeout(hoverTimer);

		const startHover = () => {
			endHover();
			hoverTimer = setTimeout(() => emit("hover"), 250);
		};

		onBeforeUnmount(endHover);

		return {
			awayStyle,
			tooltipDirClass,
			status,
			label,
			longLabel,
			startHover,
			endHover,
		};
	},
});
</script>
