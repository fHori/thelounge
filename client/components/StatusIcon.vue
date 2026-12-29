<template>
	<div
		v-if="!(awayStyle && label === 'Online')"
		:class="[
			'status-icon',
			'tooltipped tooltipped-no-touch',
			tooltipDirClass,
			{'status-style-away': awayStyle},
		]"
		:data-tooltip="label"
		role="img"
		:aria-label="label"
	>
		<span
			v-if="awayStyle && label === 'Away'"
			class="status-zzz"
			aria-hidden="true"
			translate="no"
			><i>z</i><i>z</i><i>z</i></span
		>
		<span v-else :class="statusClass" />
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
import {computed, PropType, defineComponent} from "vue";
import {useStore} from "../js/store";

export default defineComponent({
	name: "StatusIcon",
	props: {
		online: Boolean,
		away: Boolean,
		tooltipDir: String as PropType<"n" | "s" | "e" | "w">,
	},
	setup(props) {
		const store = useStore();
		const awayStyle = computed(() => store.state.settings.statusStyle === "away");

		const tooltipDirClass = computed(
			() => `tooltipped-${props.tooltipDir ? props.tooltipDir : "w"}`
		);

		const label = computed(() => {
			if (props.away) {
				return "Away";
			} else if (props.online) {
				return "Online";
			}

			return "Offline";
		});

		const statusClass = computed(() => `status-${label.value.toLowerCase()}`);

		return {
			awayStyle,
			tooltipDirClass,
			statusClass,
			label,
		};
	},
});
</script>
