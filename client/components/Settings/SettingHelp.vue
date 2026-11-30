<template>
	<button
		type="button"
		class="setting-help tooltipped tooltipped-ne tooltipped-multiline tooltipped-no-touch"
		:aria-label="text"
		:aria-expanded="open"
		@click.prevent="$emit('toggle')"
	>
		?
	</button>
</template>

<script lang="ts">
import {defineComponent} from "vue";

// The "?" next to a setting: its text shows as a tooltip on hover, and
// clicking (or tapping, on a phone) shows it under the label
export default defineComponent({
	name: "SettingHelp",
	props: {
		text: {type: String, required: true},
		open: {type: Boolean, default: false},
	},
	emits: ["toggle"],
});
</script>
