<template>
	<!-- Remounted after each drop: Sortable has moved nodes between lists -->
	<div :key="renderKey" class="channels channel-categories">
		<Draggable
			draggable=".channel-list-item[data-item]"
			:empty-insert-threshold="16"
			ghost-class="ui-sortable-ghost"
			drag-class="ui-sortable-dragging"
			:group="channelGroup"
			:list="grouped.uncategorized"
			:delay="LONG_TOUCH_DURATION"
			:delay-on-touch-only="true"
			:touch-start-threshold="10"
			class="category-channels uncategorized"
			data-category=""
			item-key="id"
			@change="onChannelDrop"
			@choose="(e) => $emit('choose', e)"
			@unchoose="(e) => $emit('unchoose', e)"
		>
			<template v-slot:item="{element: channel}">
				<Channel
					:key="channel.id"
					:data-item="channel.id"
					:channel="channel"
					:network="network"
					:active="isActive(channel)"
				/>
			</template>
		</Draggable>

		<Draggable
			draggable=".channel-category"
			handle=".channel-category-header"
			ghost-class="ui-sortable-ghost"
			drag-class="ui-sortable-dragging"
			:group="'categories-' + network.uuid"
			:list="grouped.groups"
			:delay="LONG_TOUCH_DURATION"
			:delay-on-touch-only="true"
			:touch-start-threshold="10"
			item-key="key"
			@change="onCategoryDrop"
			@choose="(e) => $emit('choose', e)"
			@unchoose="(e) => $emit('unchoose', e)"
		>
			<template v-slot:item="{element: group}">
				<div
					v-if="!network.isCollapsed || group.channels.some(isShownCollapsed)"
					class="channel-category"
					:class="{collapsed: isCollapsed(group)}"
					:data-category="group.category.id"
				>
					<Draggable
						draggable=".channel-list-item[data-item]"
						ghost-class="ui-sortable-ghost"
						drag-class="ui-sortable-dragging"
						:group="channelGroup"
						:list="group.channels"
						:delay="LONG_TOUCH_DURATION"
						:delay-on-touch-only="true"
						:touch-start-threshold="10"
						class="category-channels"
						:data-category="group.category.id"
						item-key="id"
						@change="onChannelDrop"
						@choose="(e) => $emit('choose', e)"
						@unchoose="(e) => $emit('unchoose', e)"
					>
						<!-- Inside the list, so dropping on the heading puts a channel in it -->
						<template v-slot:before>
							<div
								class="channel-list-item channel-category-header"
								role="button"
								tabindex="0"
								:aria-expanded="!isCollapsed(group)"
								:title="group.category.name"
								@click="toggle(group)"
								@keydown.enter.self.prevent="toggle(group)"
								@keydown.space.self.prevent="toggle(group)"
								@keydown.f2.self.prevent="editing = group.category.id"
								@contextmenu.prevent="openMenu($event, group)"
							>
								<span class="category-collapse-icon" aria-hidden="true"></span>
								<input
									v-if="editing === group.category.id"
									ref="nameInput"
									class="category-name-input"
									:value="group.category.name"
									:maxlength="nameLimit"
									aria-label="Category name"
									@click.stop
									@keydown.enter.prevent="finishRename($event, group)"
									@keydown.escape.prevent="editing = null"
									@blur="finishRename($event, group)"
								/>
								<span v-else class="category-name">{{ group.category.name }}</span>
							</div>
						</template>
						<template v-slot:item="{element: channel}">
							<Channel
								v-if="!isCollapsed(group) || isShownCollapsed(channel)"
								:key="channel.id"
								:data-item="channel.id"
								:channel="channel"
								:network="network"
								:active="isActive(channel)"
							/>
						</template>
					</Draggable>
				</div>
			</template>
		</Draggable>
		<slot name="after"></slot>
	</div>
</template>

<style>
.channel-category-header {
	color: color-mix(in srgb, var(--sidebar-text-strong-color) 70%, transparent);
	user-select: none;
	padding-top: 14px;
	padding-bottom: 4px;
	align-items: center;
}

.channel-category-header:hover {
	color: var(--sidebar-text-strong-color);
}

.category-collapse-icon {
	font-family: "Font Awesome 7 Pro";
	font-size: 10px;
	margin: 0 8px 0 2px;
	width: 10px;
	opacity: 0.8;
}

.category-collapse-icon::before {
	content: "\f0d7"; /* caret-down */
}

.channel-category.collapsed .category-collapse-icon::before {
	content: "\f0da"; /* caret-right */
}

.category-name {
	flex-grow: 1;
	overflow: hidden;
	white-space: nowrap;
	font-size: 12px;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	mask-image: linear-gradient(270deg, #0000, #000 20px);
}

/* Edited in place, in the heading's own type */
.category-name-input {
	flex-grow: 1;
	min-width: 0;
	height: 18px;
	margin: 0;
	padding: 0 4px;
	border: 0;
	border-radius: 3px;
	outline: 1px solid var(--button-color);
	background-color: var(--sidebar-input-bg-color);
	color: var(--sidebar-text-strong-color);
	font: inherit;
	font-size: 12px;
	font-weight: 700;
	letter-spacing: 0.04em;
	text-transform: uppercase;
}

/* Room to drop a channel back out of every category */
.category-channels.uncategorized {
	min-height: 8px;
}
</style>

<script lang="ts">
import {computed, defineComponent, nextTick, PropType, ref, watch} from "vue";
import Draggable from "./Draggable.vue";
import Channel from "./Channel.vue";
import eventbus from "../js/eventbus";
import {useStore} from "../js/store";
import type {ClientChan, ClientNetwork} from "../js/types";
import type {ContextMenuItem} from "../js/helpers/contextMenu";
import {
	applyDrop,
	collapsedCategories,
	createCategory,
	deleteCategory,
	editingCategory,
	groupChannels,
	networkCategories,
	openAfterDrop,
	renameCategory,
	setCategoryCollapsed,
	sortCategories,
	canCreateCategory,
	shownWhenCollapsed,
	type CategoryGroup,
} from "../js/channelCategories";
import {channelCategoryLimits} from "../../shared/channelCategories";

// Channel ids in a list's DOM order, leaving out Sortable's hidden clone
const idsIn = (list: Element) => [
	...new Set(
		[...list.children]
			.filter((el) => (el as HTMLElement).style.display !== "none")
			.map((el) => parseInt(el.getAttribute("data-item") ?? "", 10))
			.filter((id) => !isNaN(id))
	),
];

export default defineComponent({
	name: "ChannelCategories",
	components: {Draggable, Channel},
	props: {
		network: {type: Object as PropType<ClientNetwork>, required: true},
	},
	emits: ["choose", "unchoose"],
	setup(props) {
		const store = useStore();
		const LONG_TOUCH_DURATION = 500;
		const nameInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null);
		const renderKey = ref(0);
		const channelGroup = computed(() => "category-channels-" + props.network.uuid);

		const grouped = computed(() => {
			const {uncategorized, groups} = groupChannels(
				props.network,
				networkCategories(props.network.uuid)
			);

			return {
				uncategorized,
				// Draggable keys items by a property; categories have no own key prop
				groups: groups.map((g) => ({...g, key: g.category.id})),
			};
		});

		const isActive = (channel: ClientChan) => store.state.activeChannel?.channel === channel;

		const isShownCollapsed = (channel: ClientChan) =>
			shownWhenCollapsed(channel, props.network.isCollapsed);

		const isCollapsed = (group: CategoryGroup) =>
			props.network.isCollapsed || collapsedCategories.has(group.category.id);

		const toggle = (group: CategoryGroup) => {
			if (editingCategory.value === group.category.id) {
				return;
			}

			setCategoryCollapsed(group.category.id, !collapsedCategories.has(group.category.id));
		};

		watch(
			editingCategory,
			(id) => {
				if (!id) {
					return;
				}

				void nextTick(() => {
					const input = Array.isArray(nameInput.value)
						? nameInput.value[0]
						: nameInput.value;
					input?.focus();
					input?.select();
				});
			},
			{immediate: true}
		);

		const finishRename = (event: Event, group: CategoryGroup) => {
			if (editingCategory.value !== group.category.id) {
				return;
			}

			editingCategory.value = null;
			renameCategory(
				props.network.uuid,
				group.category.id,
				(event.target as HTMLInputElement).value
			);
		};

		const openMenu = (event: MouseEvent, group: CategoryGroup) => {
			const items: ContextMenuItem[] = [
				{
					label: group.category.name,
					type: "item",
					class: "category",
				},
				{type: "divider"},
				{
					label: "Rename category",
					type: "item",
					class: "edit",
					action() {
						editingCategory.value = group.category.id;
					},
				},
			];

			if (canCreateCategory(props.network.uuid)) {
				items.push({
					label: "Create category",
					type: "item",
					class: "category-add",
					action() {
						createCategory(props.network);
					},
				});
			}

			items.push({
				label: "Delete category",
				type: "item",
				class: "close",
				action() {
					eventbus.emit(
						"confirm-dialog",
						{
							title: "Delete category?",
							text: `Its channels stay, and move out of ${group.category.name}.`,
							button: "Delete",
						},
						(confirmed: boolean) => {
							if (confirmed) {
								deleteCategory(props.network.uuid, group.category.id);
							}
						}
					);
				},
			});

			eventbus.emit("contextmenu:items", {event, items});
		};

		const onChannelDrop = (e: {
			item: HTMLElement;
			from: HTMLElement;
			to: HTMLElement;
			oldIndex?: number;
			newIndex?: number;
		}) => {
			if (e.from === e.to && e.oldIndex === e.newIndex) {
				return;
			}

			const lists = new Map<string, number[]>();

			for (const list of new Set([e.from, e.to])) {
				lists.set(list.getAttribute("data-category") ?? "", idsIn(list));
			}

			applyDrop(props.network, lists);
			openAfterDrop(
				e.from.getAttribute("data-category") ?? "",
				e.to.getAttribute("data-category") ?? ""
			);
			renderKey.value++;
		};

		const onCategoryDrop = (e: {
			item: HTMLElement;
			from: HTMLElement;
			oldIndex?: number;
			newIndex?: number;
		}) => {
			if (e.oldIndex === e.newIndex) {
				return;
			}

			const ids = [...e.from.children]
				.map((el) => el.getAttribute("data-category"))
				.filter((id): id is string => !!id);

			sortCategories(props.network.uuid, ids);
			renderKey.value++;
		};

		return {
			store,
			LONG_TOUCH_DURATION,
			nameLimit: channelCategoryLimits.name,
			nameInput,
			renderKey,
			channelGroup,
			grouped,
			editing: editingCategory,
			isActive,
			isShownCollapsed,
			isCollapsed,
			toggle,
			finishRename,
			openMenu,
			onChannelDrop,
			onCategoryDrop,
		};
	},
});
</script>
