<template>
	<div class="color-field" :class="{changed}">
		<input
			type="color"
			class="color-field-swatch"
			:aria-label="'Pick ' + label.toLowerCase()"
			:value="value"
			@input="onPick"
			@change="onPickDone"
		/>
		<input
			:id="id"
			v-model="text"
			class="input color-field-hex"
			spellcheck="false"
			autocomplete="off"
			maxlength="7"
			:aria-invalid="invalid"
			@keydown.enter.prevent="onTextDone"
			@blur="onTextDone"
		/>
		<button
			v-if="changed"
			type="button"
			class="color-field-reset tooltipped tooltipped-n tooltipped-no-touch"
			:aria-label="'Reset ' + label.toLowerCase()"
			@click="$emit('reset')"
		>
			<span class="color-field-reset-icon" aria-hidden="true"></span>
		</button>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {normalizeHex} from "../../js/themeColors";

// A colour swatch and its hex value. Dragging the picker previews, letting go
// (or Enter / leaving the hex box) commits.
export default defineComponent({
	name: "ColorField",
	props: {
		id: {type: String, required: true},
		label: {type: String, required: true},
		value: {type: String, required: true},
		changed: {type: Boolean, default: false},
	},
	emits: ["preview", "commit", "reset"],
	setup(props, {emit}) {
		const text = ref(props.value);
		const invalid = computed(() => normalizeHex(text.value) === null);

		watch(
			() => props.value,
			(value) => {
				text.value = value;
			}
		);

		const onPick = (event: Event) => {
			const value = (event.target as HTMLInputElement).value;
			text.value = value;
			emit("preview", value);
		};

		const onPickDone = (event: Event) => {
			emit("commit", (event.target as HTMLInputElement).value);
		};

		const onTextDone = () => {
			const hex = normalizeHex(text.value);

			if (!hex) {
				text.value = props.value;
				return;
			}

			text.value = hex;

			if (hex !== props.value) {
				emit("commit", hex);
			}
		};

		return {text, invalid, onPick, onPickDone, onTextDone};
	},
});
</script>
