<template>
	<div>
		<h1 class="settings-page-title">Plugins</h1>

		<ul class="help-plugins">
			<li v-for="plugin in plugins" :key="plugin.name">
				<code :title="plugin.name">{{ plugin.displayName }}</code>
				{{ plugin.version }}
				<template v-if="plugin.upstream">
					<span class="help-plugin-upstream">4.x</span>
					<SettingHelp
						:text="upstreamHelp"
						:open="openHelp === plugin.name"
						@toggle="openHelp = openHelp === plugin.name ? '' : plugin.name"
					/>
					<p v-if="openHelp === plugin.name" class="help-plugin-note">
						{{ upstreamHelp }}
					</p>
				</template>
			</li>
		</ul>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import SettingHelp from "../Settings/SettingHelp.vue";

export default defineComponent({
	name: "HelpPlugins",
	components: {SettingHelp},
	setup() {
		const store = useStore();
		const plugins = computed(() => store.state.serverConfiguration?.plugins ?? []);
		const openHelp = ref("");
		const upstreamHelp = "Made for The Lounge 4.x. May not work as expected.";
		return {plugins, openHelp, upstreamHelp};
	},
});
</script>
