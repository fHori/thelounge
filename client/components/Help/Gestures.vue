<template>
	<div>
		<h1 class="settings-page-title">Gestures</h1>

		<div class="help-item">
			<div class="subject gesture">Single-Finger Swipe Left</div>
			<div class="description">
				<p>Hide sidebar.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject gesture">Single-Finger Swipe Right</div>
			<div class="description">
				<p>Show sidebar.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject gesture">Two-Finger Swipe Left</div>
			<div class="description">
				<p>Switch to the next window in the channel list.</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject gesture">Two-Finger Swipe Right</div>
			<div class="description">
				<p>Switch to the previous window in the channel list.</p>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";

export default defineComponent({
	name: "HelpGestures",
	setup() {
		return {};
	},
});
</script>
