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
		</div>
		<div class="setting-range">
			<div class="setting-range-slider">
				<input
					:id="'setting-' + name"
					type="range"
					:min="min"
					:max="max"
					:value="current"
					:style="{'--range-fill': fill}"
					@input="onInput"
					@change.stop="onChange"
				/>
				<div class="setting-range-ticks" aria-hidden="true">
					<i v-for="step in steps" :key="step" :class="{on: step <= current}" />
				</div>
			</div>
			<output :for="'setting-' + name" aria-hidden="true">{{ current }}</output>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import SettingHelp from "./SettingHelp.vue";
import {themeOwnsSetting} from "../../js/store-settings";

// A slider for a whole number. It has no name, so the settings form's change
// handler (which saves strings) leaves it alone; the page saves the number
// from the select event once the slider is let go.
export default defineComponent({
	name: "SettingRange",
	components: {SettingHelp},
	props: {
		name: {type: String, required: true},
		label: {type: String, required: true},
		description: {type: String, default: ""},
		min: {type: Number, required: true},
		max: {type: Number, required: true},
		modelValue: {type: Number, required: true},
	},
	emits: ["select"],
	setup(props, {emit}) {
		const current = ref(props.modelValue);

		watch(
			() => props.modelValue,
			(value) => (current.value = value)
		);

		const fill = computed(
			() => `${((current.value - props.min) / (props.max - props.min)) * 100}%`
		);

		const steps = computed(() =>
			Array.from({length: props.max - props.min + 1}, (_, i) => props.min + i)
		);

		const onInput = (event: Event) => {
			current.value = Number((event.target as HTMLInputElement).value);
		};

		const onChange = (event: Event) => {
			onInput(event);
			emit("select", current.value);
		};

		return {current, fill, steps, onInput, onChange, helpOpen: ref(false), themeOwnsSetting};
	},
});
</script>
