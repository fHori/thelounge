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
					:step="step"
					:value="current"
					:aria-valuetext="unit ? current + unit : undefined"
					:style="{'--range-fill': fill}"
					@input="onInput"
					@change.stop="onChange"
				/>
				<div class="setting-range-ticks" aria-hidden="true">
					<i v-for="tick in ticks" :key="tick" :class="{on: tick <= current}" />
				</div>
			</div>
			<output :for="'setting-' + name" aria-hidden="true">{{ current }}{{ unit }}</output>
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
		step: {type: Number, default: 1},
		// Shown after the number, like "%"
		unit: {type: String, default: ""},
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

		const ticks = computed(() =>
			Array.from(
				{length: Math.floor((props.max - props.min) / props.step) + 1},
				(_, i) => props.min + i * props.step
			)
		);

		const onInput = (event: Event) => {
			current.value = Number((event.target as HTMLInputElement).value);
		};

		const onChange = (event: Event) => {
			onInput(event);
			emit("select", current.value);
		};

		return {current, fill, ticks, onInput, onChange, helpOpen: ref(false), themeOwnsSetting};
	},
});
</script>
