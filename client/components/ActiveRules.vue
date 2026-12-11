<template>
	<div class="active-rules">
		<div v-for="group in groups" :key="group.label" class="active-rules-group">
			<span class="active-rules-label">{{ group.label }}</span>
			<span class="active-rules-entries">
				<span
					v-for="(entry, i) in group.entries"
					:key="entry.source + i + entry.text"
					:class="['active-rule', 'active-rule-' + entry.source, {off: entry.off}]"
					:title="titleOf(entry)"
					>{{ entry.text }}</span
				>
				<span v-if="!group.entries.length" class="active-rules-none">None</span>
			</span>
		</div>
	</div>
</template>

<style>
/* Labels share one column so wrapped chips stay beside their label */
.active-rules {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: var(--space-1) var(--space-3);
	align-items: baseline;
	min-width: 0;
}

.active-rules-group {
	display: contents;
}

.active-rules-label {
	color: var(--ui-text-muted);
	font-size: 0.875em;
}

.active-rules-entries {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-1);
	min-width: 0;
}

.active-rules-none {
	color: var(--ui-text-muted);
}

.active-rule {
	padding: 1px var(--space-2);
	border: 1px solid var(--ui-border);
	border-radius: var(--radius-pill);
	font-size: 0.875em;
	overflow-wrap: anywhere;
}

.active-rule-network,
.active-rule-nick {
	border-color: transparent;
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
}

.active-rule-server {
	border-style: dashed;
}

.active-rule.off {
	color: var(--ui-text-muted);
	text-decoration: line-through;
	opacity: 0.7;
}
</style>

<script lang="ts">
import {defineComponent, PropType} from "vue";

export type ActiveRuleSource = "network" | "global" | "server" | "nick";

export type ActiveRule = {text: string; source: ActiveRuleSource; off?: boolean};

export type ActiveRuleGroup = {label: string; entries: ActiveRule[]};

const sourceNames: Record<ActiveRuleSource, string> = {
	network: "This network",
	global: "Global, from Settings",
	server: "Set by the server admin",
	nick: "Your nick",
};

/** What applies on a network: its own entries and the global ones, by where they come from */
export default defineComponent({
	name: "ActiveRules",
	props: {
		groups: {type: Array as PropType<ActiveRuleGroup[]>, required: true},
	},
	setup() {
		const titleOf = (entry: ActiveRule) =>
			sourceNames[entry.source] + (entry.off ? " (ignored here)" : "");

		return {titleOf};
	},
});
</script>
