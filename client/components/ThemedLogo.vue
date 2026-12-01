<template>
	<!-- eslint-disable-next-line vue/no-v-html -- our own SVG files, bundled at build time -->
	<span
		:class="['themed-logo', inverted ? 'logo-inverted' : 'logo']"
		role="img"
		aria-label="The Lounge"
		v-html="svg"
	/>
</template>

<style>
.themed-logo {
	display: inline-block;
	line-height: 0;
}

#sign-in .sign-in-logo {
	width: 256px;
	height: 170px;
}

.themed-logo svg {
	width: auto;
	height: 100%;
}
</style>

<script lang="ts">
import {computed, defineComponent, type PropType} from "vue";
import {themableLogo as themable} from "../js/themableLogo";

const files = import.meta.glob<string>("../public/img/logo-*transparent-bg*.svg", {
	query: "?raw",
	import: "default",
	eager: true,
});

const cache = new Map<string, string>();

export default defineComponent({
	name: "ThemedLogo",
	props: {
		layout: {type: String as PropType<"" | "horizontal" | "vertical">, default: ""},
		inverted: {type: Boolean, default: false},
	},
	setup(props) {
		const svg = computed(() => {
			const name = `logo-${props.layout ? props.layout + "-" : ""}transparent-bg${props.inverted ? "-inverted" : ""}.svg`;

			if (!cache.has(name)) {
				cache.set(name, themable(files[`../public/img/${name}`] ?? ""));
			}

			return cache.get(name);
		});

		return {svg};
	},
});
</script>
