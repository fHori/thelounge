<template>
	<div id="user-actions-settings" @change.stop>
		<h1 class="settings-page-title">User actions</h1>
		<p class="settings-page-intro">Define custom functions in a nick's right-click menu.</p>

		<SettingCard title="Actions">
			<div data-setting="userActions">
				<div v-if="readOnly" class="setting-section-intro">
					Made by a newer version. Update to edit these.
				</div>
				<div v-else-if="actions.length === 0" class="setting-section-intro">
					No actions yet
				</div>

				<Draggable
					:list="actions"
					item-key="id"
					handle=".user-action-handle"
					draggable=".user-action"
					ghost-class="ui-sortable-ghost"
					drag-class="ui-sortable-dragging"
					@change="onSort"
				>
					<template v-slot:item="{element: action}">
						<div class="user-action setting-row">
							<span
								v-if="!readOnly"
								class="user-action-handle"
								aria-hidden="true"
								title="Drag to reorder"
							/>
							<div class="setting-row-text">
								<div class="setting-row-label ua-row-label template-text">
									<span
										v-for="(token, i) in templateTokens(
											rowLabel(action),
											false
										)"
										:key="i"
										:class="`template-${token.kind}`"
										>{{ token.text }}</span
									>
								</div>
								<div class="setting-row-description">
									{{ networkSummary(action, networks) }}
								</div>
								<ul class="ua-row-sends template-text">
									<template v-for="(send, i) in summary(action).lines" :key="i">
										<li class="ua-row-to">
											{{ send.to || "current channel" }}
										</li>
										<li class="ua-row-line">
											<span
												v-for="(token, j) in templateTokens(
													send.line,
													true
												)"
												:key="j"
												:class="`template-${token.kind}`"
												>{{ token.text }}</span
											>
										</li>
									</template>
									<li v-if="summary(action).more > 0" class="ua-row-more">
										+{{ summary(action).more }} more
									</li>
								</ul>
							</div>
							<div v-if="!readOnly" class="ui-row-actions">
								<button type="button" class="btn btn-small" @click="edit(action)">
									Edit
								</button>
								<button
									type="button"
									class="btn btn-small"
									@click="duplicate(action)"
								>
									Duplicate
								</button>
								<button type="button" class="btn btn-small" @click="remove(action)">
									Delete
								</button>
							</div>
						</div>
					</template>
				</Draggable>

				<div v-if="error" class="error">{{ error }}</div>
				<div v-if="!readOnly" class="user-actions-add">
					<button type="button" class="btn btn-small" @click="add">Add action</button>
				</div>
			</div>
		</SettingCard>
	</div>
</template>

<style>
#user-actions-settings .user-action-handle {
	align-self: stretch;
	width: 14px;
	margin-right: var(--space-2);
	cursor: grab;
	background: radial-gradient(currentcolor 1px, transparent 1.5px) 0 0 / 5px 5px;
	opacity: 0.4;
}

/* Where each line goes, then the line: two columns, lines wrap */
#user-actions-settings .ua-row-sends {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: 3px 10px;
	margin: 8px 0 0;
	padding: 0;
	list-style: none;
	font-family: var(--font-family-mono);
	font-size: 12px;
	line-height: 1.6;
	color: var(--body-color);
}

#user-actions-settings .ua-row-line {
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

#user-actions-settings .ua-row-to {
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-row-to::before {
	content: "→ ";
}

/* Outside a field the pills can take room of their own */
#user-actions-settings .ua-row-label .template-placeholder,
#user-actions-settings .ua-row-sends .template-placeholder {
	margin: 0 2px;
}

#user-actions-settings .ua-row-more {
	grid-column: 1 / -1;
	color: var(--ui-text-muted);
}

#user-actions-settings .user-actions-add {
	padding-top: 10px;
}

@media screen and (width <= 480px) {
	#user-actions-settings .setting-row {
		flex-direction: column;
		gap: var(--space-2);
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, ref, watch} from "vue";
import {useRouter} from "vue-router";
import type Sortable from "sortablejs";
import {useStore} from "../../js/store";
import eventbus from "../../js/eventbus";
import {
	networkSummary,
	newActionId,
	parseUserActions,
	serializeUserActions,
	templateLabel,
	templateTokens,
} from "../../js/userActions";
import {isValidUserActions, type UserAction} from "../../../shared/userActions";
import Draggable from "../Draggable.vue";
import SettingCard from "./SettingCard.vue";

const copy = (action: UserAction): UserAction => JSON.parse(JSON.stringify(action)) as UserAction;

export default defineComponent({
	name: "UserActions",
	components: {Draggable, SettingCard},
	setup() {
		const store = useStore();
		const router = useRouter();
		const data = computed(() => parseUserActions(store.state.settings.userActions));
		const readOnly = computed(() => data.value.v > 1);
		// A copy, so dragging doesn't write into the parsed setting
		const actions = ref<UserAction[]>([]);
		const error = ref("");

		const networks = computed(() =>
			store.state.networks.map((network) => ({uuid: network.uuid, name: network.name}))
		);

		const sync = () => {
			actions.value = data.value.actions.map(copy);
		};

		sync();

		// Saved from another device, or on an action's screen
		watch(data, sync);

		const rowLabel = templateLabel;

		// The first lines an action sends, with where they go, for its row
		const summary = (action: UserAction) => {
			const all = action.steps.flatMap((step) =>
				step.kind === "send" && typeof step.text === "string"
					? step.text
							.split("\n")
							.filter((line) => line.trim())
							.map((line) => ({
								to: typeof step.to === "string" ? step.to.trim() : "",
								line,
							}))
					: []
			);
			return {lines: all.slice(0, 3), more: Math.max(0, all.length - 3)};
		};

		// The saved list as it is now, which another device may have changed
		const fresh = () => data.value.actions.map(copy);

		const write = (list: UserAction[]) => {
			const value = serializeUserActions({...data.value, actions: list});

			if (!isValidUserActions(value)) {
				error.value = "Too large to save";
				// Put back what's saved, also undoing a drag
				sync();
				return false;
			}

			void store.dispatch("settings/update", {name: "userActions", value, sync: true});
			error.value = "";
			actions.value = list.map(copy);
			return true;
		};

		// Adding and editing happen on an action's own screen
		const add = () => {
			void router.push({name: "UserActionAdd"});
		};

		const edit = (action: UserAction) => {
			void router.push({name: "UserActionEdit", params: {id: action.id}});
		};

		const duplicate = (action: UserAction) => {
			const list = fresh();
			const index = list.findIndex((a) => a.id === action.id);
			list.splice(index + 1, 0, {...copy(action), id: newActionId()});
			write(list);
		};

		const remove = (action: UserAction) => {
			eventbus.emit(
				"confirm-dialog",
				{
					title: "Delete action",
					text: `Delete "${rowLabel(action)}"?`,
					button: "Delete",
				},
				(result: boolean) => {
					if (result) {
						write(fresh().filter((a) => a.id !== action.id));
					}
				}
			);
		};

		const onSort = (event: Sortable.SortableEvent) => {
			const {oldIndex, newIndex} = event;

			if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) {
				return;
			}

			const list = [...actions.value];
			const [moved] = list.splice(oldIndex, 1);
			list.splice(newIndex, 0, moved);
			write(list);
		};

		return {
			actions,
			add,
			duplicate,
			edit,
			error,
			networkSummary,
			networks,
			onSort,
			readOnly,
			remove,
			rowLabel,
			summary,
			templateTokens,
		};
	},
});
</script>
