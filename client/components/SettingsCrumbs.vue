<template>
	<router-link
		v-if="back"
		:to="back.to!"
		class="settings-back settings-crumbs-back"
		:aria-label="`Back to ${back.label}`"
	>
	</router-link>
	<nav class="title settings-crumbs" aria-label="Breadcrumb">
		<template v-for="(crumb, i) in crumbs" :key="i">
			<span v-if="i > 0" class="sep" aria-hidden="true" />
			<router-link v-if="crumb.to" :to="crumb.to">{{ crumb.label }}</router-link>
			<span v-else aria-current="page">{{ crumb.label }}</span>
		</template>
	</nav>
</template>

<style>
.settings-crumbs {
	display: flex;
	cursor: default;
	align-items: center;
	gap: 6px;
	min-width: 0;
	line-height: 20px;
	white-space: nowrap;
}

.settings-crumbs a {
	display: inline-block;
	line-height: 20px;
	margin: 0 -4px;
	padding: 3px 4px;
	border-radius: 5px;
	color: var(--body-color-muted);
	font-weight: 500;
	text-decoration: none;
}

.settings-crumbs a:hover {
	background: var(--settings-soft);
	color: var(--body-color);
	text-decoration: none;
}

/* Only keyboard focus gets a ring, drawn inside the pill so the header
   doesn't clip it */
.settings-crumbs a:focus {
	outline: none;
}

.settings-crumbs a:focus-visible {
	outline: 2px solid var(--link-color);
	outline-offset: -2px;
}

.settings-crumbs .sep::before {
	content: "\f054"; /* chevron right */
	font: normal normal 900 9px/1 "Font Awesome 7 Pro";
	color: var(--body-color-muted);
}

.settings-crumbs [aria-current] {
	overflow: hidden;
	text-overflow: ellipsis;
}

/* Phones: a back arrow instead of the whole trail */
@media screen and (width <= 768px) {
	.settings-header .settings-crumbs-back {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		color: var(--body-color-muted);
	}

	.settings-header .settings-crumbs-back::before {
		content: "\f053"; /* chevron left */
		font: normal normal 900 15px/1 "Font Awesome 7 Pro";
	}

	.settings-crumbs a,
	.settings-crumbs .sep {
		display: none;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, PropType} from "vue";
import type {RouteLocationRaw} from "vue-router";

/** One step of the trail; the page you're on has no `to` */
export type Crumb = {label: string; to?: RouteLocationRaw};

export default defineComponent({
	name: "SettingsCrumbs",
	props: {
		crumbs: {type: Array as PropType<Crumb[]>, required: true},
	},
	setup(props) {
		// Phones show only a back arrow, to the nearest page up the trail
		const back = computed(() => [...props.crumbs].reverse().find((c) => c.to) ?? null);

		return {back};
	},
});
</script>
