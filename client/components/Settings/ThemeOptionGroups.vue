<template>
	<SettingCard v-for="group in groups" :key="group" :title="group">
		<ThemeOptions :group="group" />
	</SettingCard>
</template>

<script lang="ts">
import {computed, defineComponent} from "vue";
import {useStore} from "../../js/store";
import {selectedTheme} from "../../js/themeOptions";
import SettingCard from "./SettingCard.vue";
import ThemeOptions from "./ThemeOptions.vue";

// A section per group the selected theme puts its options in, in the order
// the groups first appear
export default defineComponent({
	name: "ThemeOptionGroups",
	components: {SettingCard, ThemeOptions},
	setup() {
		const store = useStore();

		const groups = computed(() => {
			void store.state.settings.theme;
			const options = Object.values(selectedTheme(store)?.options || {});
			return [...new Set(options.flatMap((option) => (option.group ? [option.group] : [])))];
		});

		return {groups};
	},
});
</script>
