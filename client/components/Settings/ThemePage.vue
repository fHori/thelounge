<template>
	<div v-if="theme">
		<h1 class="settings-page-title">{{ theme.displayName }}</h1>
		<SettingCard v-if="hasUngrouped" title="General">
			<ThemeOptions />
		</SettingCard>
		<ThemeOptionGroups />
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, watch} from "vue";
import {useRouter} from "vue-router";
import {useStore} from "../../js/store";
import {themeWithPage} from "../../js/themeOptions";
import SettingCard from "./SettingCard.vue";
import ThemeOptions from "./ThemeOptions.vue";
import ThemeOptionGroups from "./ThemeOptionGroups.vue";

// The options of a theme that asks for a page of its own ("settingsPage")
export default defineComponent({
	name: "ThemePage",
	components: {SettingCard, ThemeOptions, ThemeOptionGroups},
	setup() {
		const store = useStore();
		const router = useRouter();
		const theme = computed(() => themeWithPage(store));
		const hasUngrouped = computed(() =>
			Object.values(theme.value?.options || {}).some((option) => !option.group)
		);

		// Another device picked a theme without a page
		watch(theme, (now) => {
			if (!now) {
				void router.replace({name: "Appearance"});
			}
		});

		return {theme, hasUngrouped};
	},
});
</script>
