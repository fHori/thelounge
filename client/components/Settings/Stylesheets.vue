<template>
	<div>
		<h1 class="settings-page-title">Stylesheets</h1>

		<SettingCard title="Custom stylesheet">
			<div class="setting-block" data-setting="userStyles">
				<label for="user-specified-css-input" class="sr-only">Custom stylesheet</label>
				<textarea
					id="user-specified-css-input"
					:value="store.state.settings.userStyles"
					class="input"
					name="userStyles"
					placeholder="/* CSS for this device */"
				/>
			</div>
		</SettingCard>

		<SettingCard v-if="store.state.networks.length" title="Network stylesheets">
			<NetworkStyles />
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {useStore} from "../../js/store";
import NetworkStyles from "./NetworkStyles.vue";
import SettingCard from "./SettingCard.vue";

export default defineComponent({
	name: "StylesheetSettings",
	components: {NetworkStyles, SettingCard},
	setup() {
		return {store: useStore()};
	},
});
</script>
