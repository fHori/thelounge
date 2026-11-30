<template>
	<section class="setting-section">
		<h2 :id="titleId" class="setting-section-title">{{ title }}</h2>
		<div class="setting-section-body">
			<slot />
		</div>
	</section>
</template>

<script lang="ts">
import {defineComponent} from "vue";

export default defineComponent({
	name: "SettingCard",
	props: {
		title: {type: String, required: true},
		titleId: {type: String, default: undefined},
	},
});
</script>
