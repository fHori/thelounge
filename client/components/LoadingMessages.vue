<template>
	<div class="loading-messages" role="status" aria-label="Loading messages">
		<div v-for="(row, i) in rows" :key="i" class="loading-message" aria-hidden="true">
			<span class="loading-message-avatar loading-block" />
			<span class="loading-message-time loading-block" />
			<span class="loading-message-nick"
				><span class="loading-block" :style="{width: `${row.nick}px`}"
			/></span>
			<span class="loading-message-text"
				><span
					v-for="(width, line) in row.lines"
					:key="line"
					class="loading-block"
					:style="{width: `${width}%`}"
			/></span>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";

// Enough to fill a tall window, uneven like a conversation
const rows = [
	{nick: 72, lines: [46]},
	{nick: 96, lines: [82, 38]},
	{nick: 58, lines: [27]},
	{nick: 84, lines: [64]},
	{nick: 110, lines: [91, 73, 22]},
	{nick: 66, lines: [35]},
];

export default defineComponent({
	name: "LoadingMessages",
	setup() {
		return {rows: [...rows, ...rows, ...rows, ...rows]};
	},
});
</script>
