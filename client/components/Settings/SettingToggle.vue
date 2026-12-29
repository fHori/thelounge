<template>
	<div v-if="!themeOwnsSetting(name)" class="setting-row" :data-setting="name">
		<div class="setting-row-text">
			<label :for="'setting-' + name" class="setting-row-label">{{
				label
			}}</label><SettingHelp
				v-if="description"
				:text="description"
				:open="helpOpen"
				@toggle="helpOpen = !helpOpen"
			/>
			<div v-if="helpOpen" class="setting-row-description">{{ description }}</div>
			<slot />
		</div>
		<slot name="action" />
		<div class="setting-toggle">
			<input
				:id="'setting-' + name"
				:checked="checked"
				:disabled="disabled"
				:name="name"
				type="checkbox"
			/>
			<div class="toggle-track">
				<div class="toggle-thumb" />
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, ref} from "vue";
import SettingHelp from "./SettingHelp.vue";
import {themeOwnsSetting} from "../../js/store-settings";

export default defineComponent({
	name: "SettingToggle",
	components: {SettingHelp},
	props: {
		name: {type: String, required: true},
		label: {type: String, required: true},
		description: {type: String, default: ""},
		checked: {type: Boolean, required: true},
		disabled: {type: Boolean, default: false},
	},
	setup() {
		return {helpOpen: ref(false), themeOwnsSetting};
	},
});
</script>
