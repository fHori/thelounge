<template>
	<router-link v-if="config" to="/help" class="settings-nav-foot">{{ version }}</router-link>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import {useStore} from "../../js/store";

// Under the settings menu: the version, a link to About
export default defineComponent({
	name: "SettingsMenuFoot",
	setup() {
		const store = useStore();
		const config = computed(() => store.state.serverConfiguration);

		const version = computed(() => {
			const commit = config.value?.gitCommit;
			return `v${config.value?.version ?? ""}${commit ? ` (${commit})` : ""}`;
		});

		return {config, version};
	},
});
</script>
