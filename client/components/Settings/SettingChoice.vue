<template>
	<div v-if="!themeOwnsSetting(name)" class="setting-row" :data-setting="name">
		<div class="setting-row-text">
			<div :id="'setting-' + name + '-label'" class="setting-row-label">
				{{ label
				}}<SettingHelp
					v-if="description"
					:text="description"
					:open="helpOpen"
					@toggle="helpOpen = !helpOpen"
				/>
			</div>
			<div v-if="helpOpen" class="setting-row-description">{{ description }}</div>
			<slot />
		</div>
		<div
			class="setting-choice"
			role="radiogroup"
			:aria-labelledby="'setting-' + name + '-label'"
			@change.stop
		>
			<label v-for="option in options" :key="String(option.value)">
				<input
					type="radio"
					:name="'choice-' + name"
					:checked="option.value === modelValue"
					:disabled="disabled"
					@change="$emit('select', option.value)"
				/>
				<span>{{ option.label }}</span>
			</label>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, PropType, ref} from "vue";
import SettingHelp from "./SettingHelp.vue";
import {themeOwnsSetting} from "../../js/store-settings";

export type ChoiceValue = string | boolean;

// A segmented control. The radios aren't named after the setting, so the
// settings form's change handler leaves them alone; the page saves the value
// from the select event, which keeps booleans booleans.
export default defineComponent({
	name: "SettingChoice",
	components: {SettingHelp},
	props: {
		name: {type: String, required: true},
		label: {type: String, required: true},
		description: {type: String, default: ""},
		options: {
			type: Array as PropType<{value: ChoiceValue; label: string}[]>,
			required: true,
		},
		modelValue: {type: [String, Boolean] as PropType<ChoiceValue>, required: true},
		disabled: {type: Boolean, default: false},
	},
	emits: ["select"],
	setup() {
		return {helpOpen: ref(false), themeOwnsSetting};
	},
});
</script>
