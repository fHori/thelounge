<template>
	<div>
		<h1 class="settings-page-title">Autocompletion</h1>

		<p>
			To auto-complete nicknames, channels, commands, and emoji, type one of the characters
			below to open a suggestion list. Use the <kbd>↑</kbd> and <kbd>↓</kbd> keys to highlight
			an item, and insert it by pressing <kbd>Tab</kbd> or <kbd>Enter</kbd> (or by clicking
			the desired item).
		</p>
		<p>Autocompletion can be disabled in settings.</p>

		<div class="help-item">
			<div class="subject">
				<code>@</code>
			</div>
			<div class="description">
				<p>Nickname</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>#</code>
			</div>
			<div class="description">
				<p>Channel</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>/</code>
			</div>
			<div class="description">
				<p>Commands (see <router-link to="/help/commands">Commands</router-link>)</p>
			</div>
		</div>

		<div class="help-item">
			<div class="subject">
				<code>:</code>
			</div>
			<div class="description">
				<p>
					Emoji (note: requires two search characters, to avoid conflicting with common
					emoticons like <code>:)</code>)
				</p>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";

export default defineComponent({
	name: "HelpAutocompletion",
	setup() {
		return {};
	},
});
</script>
