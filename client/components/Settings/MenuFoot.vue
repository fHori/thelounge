<template>
	<div v-if="config" class="settings-nav-foot">
		<span class="tooltipped tooltipped-n" :aria-label="label" @mouseleave="label = copyLabel">
			<button type="button" class="settings-nav-version" @click="copy">{{ version }}</button>
		</span>
		<div class="settings-nav-links">
			<a href="https://github.com/fHori/thelounge" target="_blank" rel="noopener">GitHub</a>
			<router-link to="/help">About</router-link>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {copyText} from "../../js/helpers/copyText";
import {useStore} from "../../js/store";

const copyLabel = "Click to copy version";

// Under the settings menu: the version and links about the project
export default defineComponent({
	name: "SettingsMenuFoot",
	setup() {
		const store = useStore();
		const config = computed(() => store.state.serverConfiguration);
		const label = ref(copyLabel);

		const version = computed(() => {
			const commit = config.value?.gitCommit;
			return `v${config.value?.version ?? ""}${commit ? ` (${commit})` : ""}`;
		});

		const copy = async () => {
			label.value = (await copyText(version.value)) ? "Copied" : "Couldn't copy";
		};

		return {config, version, label, copyLabel, copy};
	},
});
</script>
