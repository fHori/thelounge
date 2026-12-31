<template>
	<div
		v-if="
			(queries.length > 0 && !network.isCollapsed) ||
			(network.isCollapsed && (hasUnread || hasActiveQuery))
		"
		class="dm-section"
		:class="{collapsed: isCollapsed}"
	>
		<div
			class="channel-list-item dm-section-header"
			:class="hasUnread ? 'has-unread has-highlight' : ''"
			:title="'Total Queries: ' + queries.length + ' - Total Unread: ' + totalUnreadCount"
			@click.stop="toggleCollapsed"
		>
			<span class="dm-collapse-icon" :class="{'is-collapsed': isCollapsed}"></span>
			<span class="dm-section-title">Direct Messages</span>
			<span v-if="hasUnread" class="dm-unread-badge highlight badge">{{
				totalUnreadCount
			}}</span>
		</div>

		<template v-if="!isCollapsed || hasActiveQuery || hasUnread">
			<div
				v-if="
					queries.length > 2 &&
					store.state.settings.filterDmsEnabled &&
					!isCollapsed &&
					!category
				"
				class="dm-filter"
			>
				<input
					ref="filterInput"
					v-model="filterText"
					type="text"
					placeholder="Filter DMs..."
					class="dm-filter-input input"
				/>
				<button
					type="button"
					class="dm-sort-button menu"
					:title="'Sort: ' + sortLabel"
					:aria-label="'Sort direct messages, now ' + sortLabel"
					@click.stop="openSortMenu"
				></button>
			</div>

			<Draggable
				:list="sortedQueries"
				:delay="500"
				:delay-on-touch-only="true"
				:touch-start-threshold="10"
				draggable=".dm-channel-wrapper"
				ghost-class="ui-sortable-ghost"
				drag-class="ui-sortable-dragging"
				:group="uuid"
				class="dm-list"
				item-key="id"
				@change="onDMSort"
			>
				<template v-slot:item="{element: channel}">
					<div
						v-if="shouldShowChannel(channel)"
						class="dm-channel-wrapper"
						:class="{'is-pinned': channel.pinned}"
					>
						<Channel
							:key="channel.id"
							:data-item="channel.id"
							:channel="channel"
							:network="network"
							:active="
								store.state.activeChannel &&
								channel === store.state.activeChannel.channel
							"
						/>
					</div>
				</template>
			</Draggable>

			<div
				v-if="hasHiddenChannels"
				class="channel-list-item dm-show-more"
				@click="showAll = !showAll"
			>
				{{ showAll ? "Show less" : `Show ${hiddenCount} more...` }}
			</div>
		</template>
	</div>
</template>

<style scoped>
.dm-section {
	margin-top: 4px;
}

.dm-section-header {
	color: color-mix(in srgb, var(--sidebar-text-strong-color) 70%, transparent);
	user-select: none;
}

.dm-collapse-icon {
	font-family: "Font Awesome 7 Pro";
	margin: 0 11px 0 2px;
	font-size: initial;
	width: 12px;
	opacity: 0.8;
	transition: transform 0.2s ease;
}

.dm-collapse-icon::before {
	content: "\f0d7"; /* caret-down */
}

.dm-collapse-icon.is-collapsed::before {
	content: "\f0da"; /* caret-right */
}

.dm-section-header:hover .dm-collapse-icon {
	opacity: 1;
}

.dm-section-title {
	flex-grow: 1;
	margin-right: 5px;
	overflow: hidden;
	position: relative;
	white-space: nowrap;
	font-size: 14px;
	font-weight: 700;
	text-transform: capitalize;
	mask-image: linear-gradient(270deg, #0000, #000 20px);
}

.dm-filter {
	margin: 8px;
	position: relative;
}

.dm-sort-button {
	background: none;
	border: 0;
	bottom: 0;
	color: color-mix(in srgb, var(--sidebar-text-strong-color) 35%, transparent);
	cursor: pointer;
	padding: 0 8px;
	position: absolute;
	right: 0;
	top: 0;

	&::before {
		content: "\f0b0";
		font-family: "Font Awesome 7 Pro";
		font-weight: 900;
	}

	&:hover,
	&:focus-visible {
		color: var(--sidebar-text-strong-color);
	}
}

.dm-filter-input {
	appearance: none;
	background-color: var(--sidebar-input-bg-color);
	border: 0;
	color: var(--sidebar-text-strong-color);
	margin: 0;
	padding-right: 35px;
	width: 100%;
}

.dm-filter-input::placeholder {
	color: color-mix(in srgb, var(--sidebar-text-strong-color) 35%, transparent);
}

.dm-filter-input:focus {
	outline: none;
	background-color: color-mix(in srgb, var(--sidebar-text-strong-color) 15%, transparent);
}

.dm-list {
	/* Inherit channel list styling */
}

.dm-show-more {
	color: color-mix(in srgb, var(--sidebar-text-strong-color) 50%, transparent);

	font-size: 0.85em;
	justify-content: center;
}

/* DM channel wrapper for pinned indicator */
.dm-channel-wrapper {
	position: relative;
}

.dm-channel-wrapper.is-pinned :deep(.channel-list-item:not(.has-draft:not(.active))) {
	padding: 8px 14px;

	/* Pinned indicator, replace message icon */
	&::before {
		content: "\f08d";
		rotate: 45deg;
		transform: translate(2px, 2px);
	}
}
</style>

<script lang="ts">
import storage from "../js/localStorage";
import {computed, defineComponent, PropType, ref} from "vue";
import {filterByName} from "../js/helpers/nameFilter";
import Draggable from "./Draggable.vue";
import Channel from "./Channel.vue";
import socket from "../js/socket";
import {ClientChan, ClientNetwork} from "../js/types";
import {useStore} from "../js/store";
import roundBadgeNumber from "../js/helpers/roundBadgeNumber";
import eventbus from "../js/eventbus";
import {dmSortOptions, sortDms} from "../js/helpers/dmSort";
import type {ContextMenuItem} from "../js/helpers/contextMenu";

export default defineComponent({
	name: "DirectMessageSection",
	components: {
		Draggable,
		Channel,
	},
	props: {
		network: {
			type: Object as PropType<ClientNetwork>,
			required: true,
		},
		queries: {
			type: Array as PropType<ClientChan[]>,
			required: true,
		},
		// Inside the channel list, next to the list of every network's: all of
		// them, without a filter
		category: Boolean,
	},
	setup(props) {
		const uuid = props.network.uuid + "-dms";
		const PERSISTENT_STORAGE = "thelounge.directMessages.collapsed";

		const getIsCollapsed = () => {
			const stored = storage.get(PERSISTENT_STORAGE);
			const directMessages = stored ? new Set(JSON.parse(stored)) : new Set();

			return directMessages.has(uuid);
		};

		const store = useStore();
		const isCollapsed = ref(getIsCollapsed());
		const filterText = ref("");
		const showAll = ref(false);
		const maxVisible = computed(() =>
			props.category || store.state.settings.showAllDMs ? Number.MAX_SAFE_INTEGER : 5
		);

		const isActiveQuery = (channel: ClientChan) =>
			channel.id === store.state.activeChannel?.channel.id;

		const hasActiveQuery = computed(() => props.queries.some(isActiveQuery));

		// Count of unique conversations with unread messages (not total lines)
		// Skip muted channels - they shouldn't contribute to the unread badge
		const hasUnread = computed(() => {
			return props.queries.filter((q) => q.unread > 0 && !q.muted).length > 0;
		});
		const totalUnreadCount = computed(() => {
			return roundBadgeNumber(props.queries.filter((q) => q.unread > 0 && !q.muted).length);
		});

		const filteredQueries = computed(() => {
			if (!filterText.value) {
				return props.queries;
			}

			const results = filterByName(filterText.value, props.queries, {
				extract: (q) => q.name,
			});

			return results.map((r) => r.original);
		});

		const sortedQueries = computed(() =>
			sortDms([...filteredQueries.value], store.state.settings.dmSort)
		);

		const sortLabel = computed(
			() =>
				dmSortOptions.find((o) => o.value === store.state.settings.dmSort)?.label ??
				dmSortOptions[0].label
		);

		const openSortMenu = (event: MouseEvent) => {
			const current = sortLabel.value;
			const items: ContextMenuItem[] = dmSortOptions.map((option) => ({
				label: option.label,
				type: "item",
				class: option.label === current ? "sort-active" : "sort",
				action: () =>
					void store.dispatch("settings/update", {
						name: "dmSort",
						value: option.value,
						sync: true,
					}),
			}));

			eventbus.emit("contextmenu:items", {event, items});
		};

		const visibleQueries = computed(() => {
			if (showAll.value || filterText.value) {
				return sortedQueries.value;
			}

			// Always show pinned + unread + up to maxVisible
			const pinned = sortedQueries.value.filter((q) => q.pinned);
			const unread = sortedQueries.value.filter((q) => !q.pinned && q.unread > 0);
			const rest = sortedQueries.value.filter((q) => !q.pinned && q.unread === 0);

			const remaining = Math.max(0, maxVisible.value - pinned.length - unread.length);
			const shown = rest.slice(0, remaining);

			// The open DM stays visible even when it falls past the limit
			const active = rest.slice(remaining).find(isActiveQuery);

			if (active) {
				shown.push(active);
			}

			return [...pinned, ...unread, ...shown];
		});

		const hiddenCount = computed(() => {
			return sortedQueries.value.length - visibleQueries.value.length;
		});

		const hasHiddenChannels = computed(() => {
			return hiddenCount.value > 0 && !filterText.value;
		});

		const shouldShowChannel = (channel: ClientChan) => {
			if (isActiveQuery(channel)) return true;
			if (isCollapsed.value) return channel.highlight > 0;

			return visibleQueries.value.includes(channel);
		};

		const toggleCollapsed = () => {
			isCollapsed.value = !isCollapsed.value;

			const stored = storage.get(PERSISTENT_STORAGE);
			const directMessages = stored ? new Set(JSON.parse(stored)) : new Set();

			if (isCollapsed.value) {
				directMessages.add(uuid);
			} else {
				directMessages.delete(uuid);
			}

			storage.set(PERSISTENT_STORAGE, JSON.stringify([...directMessages]));
		};

		const onDMSort = (e: {oldIndex?: number; newIndex?: number}) => {
			const {oldIndex, newIndex} = e;

			if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) {
				return;
			}

			// Emit sort event to server
			socket.emit("sort:channels", {
				network: props.network.uuid,
				order: props.network.channels.map((c) => c.id),
			});
		};

		return {
			uuid,
			store,
			isCollapsed,
			filterText,
			showAll,
			hasUnread,
			totalUnreadCount,
			sortedQueries,
			sortLabel,
			openSortMenu,
			hiddenCount,
			hasActiveQuery,
			hasHiddenChannels,
			shouldShowChannel,
			toggleCollapsed,
			onDMSort,
		};
	},
});
</script>
