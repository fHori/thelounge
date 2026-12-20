<template>
	<div id="user-actions-settings" @change.stop>
		<h1 class="settings-page-title">User actions</h1>
		<p class="settings-page-intro">Your own entries in a nick's right-click menu.</p>

		<SettingCard title="Actions">
			<div data-setting="userActions">
				<div v-if="readOnly" class="setting-section-intro">
					Made by a newer version. Update to edit these.
				</div>
				<div
					v-else-if="actions.length === 0 && editing !== 'new'"
					class="setting-section-intro"
				>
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
						<div class="user-action">
							<div v-if="editing === action.id" class="user-action-form">
								<UserActionForm
									:draft="draft!"
									:networks="networks"
									:error="error"
									@save="save"
									@cancel="cancel"
								/>
							</div>
							<div v-else class="setting-row">
								<span
									v-if="!readOnly && editing === null"
									class="user-action-handle"
									aria-hidden="true"
									title="Drag to reorder"
								/>
								<div class="setting-row-text">
									<div class="setting-row-label">{{ rowLabel(action) }}</div>
									<div class="setting-row-description">
										{{ networkSummary(action, networks) }}
									</div>
								</div>
								<div v-if="!readOnly && editing === null" class="ui-row-actions">
									<button
										type="button"
										class="btn btn-small"
										@click="edit(action)"
									>
										Edit
									</button>
									<button
										type="button"
										class="btn btn-small"
										@click="duplicate(action)"
									>
										Duplicate
									</button>
									<button
										type="button"
										class="btn btn-small"
										@click="remove(action)"
									>
										Delete
									</button>
								</div>
							</div>
						</div>
					</template>
				</Draggable>

				<div v-if="editing === 'new'" class="user-action-form">
					<UserActionForm
						:draft="draft!"
						:networks="networks"
						:error="error"
						@save="save"
						@cancel="cancel"
					/>
				</div>

				<div v-if="error && editing === null" class="error">{{ error }}</div>
				<div v-if="!readOnly && editing === null" class="user-actions-add">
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

#user-actions-settings .user-action-form {
	padding: var(--space-1) 0 14px;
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
import type Sortable from "sortablejs";
import {useStore} from "../../js/store";
import eventbus from "../../js/eventbus";
import {
	networkSummary,
	newActionId,
	parseUserActions,
	serializeUserActions,
	templateLabel,
} from "../../js/userActions";
import {isValidUserActions, type UserAction} from "../../../shared/userActions";
import Draggable from "../Draggable.vue";
import SettingCard from "./SettingCard.vue";
import UserActionForm from "./UserActionForm.vue";

const copy = (action: UserAction): UserAction => JSON.parse(JSON.stringify(action)) as UserAction;

export default defineComponent({
	name: "UserActions",
	components: {Draggable, SettingCard, UserActionForm},
	setup() {
		const store = useStore();
		const data = computed(() => parseUserActions(store.state.settings.userActions));
		const readOnly = computed(() => data.value.v > 1);
		// A copy, so dragging doesn't write into the parsed setting
		const actions = ref<UserAction[]>([]);
		const editing = ref<string | null>(null);
		const draft = ref<UserAction | null>(null);
		const error = ref("");

		const networks = computed(() =>
			store.state.networks.map((network) => ({uuid: network.uuid, name: network.name}))
		);

		const sync = () => {
			actions.value = data.value.actions.map(copy);
		};

		sync();

		// Saved from another device: show it, unless an edit is open
		watch(data, () => {
			if (editing.value === null) {
				sync();
			}
		});

		const rowLabel = templateLabel;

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

		const add = () => {
			draft.value = {
				id: newActionId(),
				label: "",
				networks: [],
				steps: [{kind: "send", to: "", text: ""}],
			};
			error.value = "";
			editing.value = "new";
		};

		const edit = (action: UserAction) => {
			draft.value = copy(action);
			error.value = "";
			editing.value = action.id;
		};

		const cancel = () => {
			editing.value = null;
			draft.value = null;
			error.value = "";
			sync();
		};

		const save = (action: UserAction) => {
			const saved = fresh();
			// An edited action another device deleted meanwhile is added back
			const list = saved.some((a) => a.id === action.id)
				? saved.map((a) => (a.id === action.id ? action : a))
				: [...saved, action];

			if (write(list)) {
				cancel();
			}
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
			cancel,
			draft,
			duplicate,
			edit,
			editing,
			error,
			networkSummary,
			networks,
			onSort,
			readOnly,
			remove,
			rowLabel,
			save,
		};
	},
});
</script>
