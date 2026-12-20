<template>
	<div class="user-action-editor" @keydown.esc.stop.prevent="$emit('cancel')">
		<label :for="ids.label" class="setting-row-text">
			<div class="setting-row-label">Label</div>
		</label>
		<TemplateInput
			:id="ids.label"
			:ref="(el) => setField('label', el)"
			v-model="form.label"
			placeholder="Report {nick}"
			@focus="activeField = 'label'"
		/>

		<label :for="ids.network" class="setting-row-text">
			<div class="setting-row-label">Networks</div>
		</label>
		<div class="user-action-networks input">
			<span v-if="picked.length === 0" class="user-action-networks-all">All networks</span>
			<span v-for="choice in pickedChoices" :key="choice.uuid" class="user-action-chip">
				{{ choice.name }}
				<button
					type="button"
					class="user-action-chip-remove"
					:aria-label="`Remove ${choice.name}`"
					@click="unpick(choice.uuid)"
				>
					×
				</button>
			</span>
			<button
				v-if="unpicked.length > 0"
				:id="ids.network"
				type="button"
				class="user-action-networks-add"
				@click="openNetworkMenu"
			>
				Add network…
			</button>
		</div>

		<div class="setting-row-text">
			<div class="setting-row-label">Steps</div>
		</div>
		<div class="user-action-insert" aria-label="Insert a placeholder">
			<button
				v-for="p in placeholderHelp"
				:key="p.name"
				type="button"
				class="user-action-insert-btn"
				:title="p.title"
				@mousedown.prevent
				@click="insert(p.name)"
			>
				{{ p.name }}
			</button>
		</div>
		<div v-for="(step, index) in form.steps" :key="index" class="user-action-step">
			<template v-if="step.kind === 'send'">
				<label :for="`${ids.prefix}-to-${index}`" class="setting-row-text">
					<div class="setting-row-label">To</div>
				</label>
				<TemplateInput
					:id="`${ids.prefix}-to-${index}`"
					:ref="(el) => setField(`to-${index}`, el)"
					v-model="step.to"
					placeholder="this channel"
					@focus="activeField = `to-${index}`"
				/>
				<label :for="`${ids.prefix}-text-${index}`" class="setting-row-text">
					<div class="setting-row-label">Lines</div>
				</label>
				<TemplateInput
					:id="`${ids.prefix}-text-${index}`"
					:ref="(el) => setField(`lines-${index}`, el)"
					v-model="step.text"
					multiline
					field-class="user-action-lines"
					placeholder="!report {nick}"
					@focus="activeField = `lines-${index}`"
				/>
			</template>
			<div v-else class="setting-row-description">Unsupported step</div>
			<div class="ui-row-actions">
				<button type="button" class="btn btn-small" @click="form.steps.splice(index, 1)">
					Remove step
				</button>
			</div>
		</div>
		<div class="ui-row-actions">
			<button type="button" class="btn btn-small" @click="addStep">Add step</button>
		</div>

		<div class="user-action-preview">
			<label :for="ids.nick" class="setting-row-text">
				<div class="setting-row-label">Preview with nick</div>
			</label>
			<input
				:id="ids.nick"
				v-model="previewNick"
				type="text"
				class="input"
				autocomplete="off"
			/>
			<ul v-if="previewLines.length > 0" class="user-action-preview-lines">
				<li v-for="(line, index) in previewLines" :key="index">{{ line }}</li>
			</ul>
			<div v-else class="setting-row-description">Nothing to send</div>
		</div>

		<div v-if="error" class="error">{{ error }}</div>
		<div class="ui-row-actions user-action-form-btns">
			<button type="button" class="btn btn-small" @click="submit">Save</button>
			<button type="button" class="btn btn-small" @click="$emit('cancel')">Cancel</button>
		</div>
	</div>
</template>

<style>
#user-actions-settings .user-action-editor .setting-row-text {
	display: block;
	padding-top: 10px;
}

#user-actions-settings .user-action-editor .input {
	width: 100%;
	margin: 6px 0 0;
}

#user-actions-settings .user-action-lines,
#user-actions-settings .user-action-preview-lines {
	font-family: var(--font-family-mono);
}

#user-actions-settings .user-action-networks {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-height: 35px;
	height: auto;
	padding: 4px 6px;
}

#user-actions-settings .user-action-networks-all {
	padding: 0 4px;
	color: var(--ui-text-muted);
}

#user-actions-settings .user-action-chip {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 2px 4px 2px 10px;
	border-radius: 999px;
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
	font-size: 13px;
	line-height: 1.4;
}

#user-actions-settings .user-action-chip-remove {
	padding: 0 6px;
	border: 0;
	background: none;
	color: inherit;
	font-size: 15px;
	line-height: 1;
	cursor: pointer;
	opacity: 0.7;
}

#user-actions-settings .user-action-chip-remove:hover {
	opacity: 1;
}

#user-actions-settings .user-action-networks-add {
	flex: 1 0 auto;
	padding: 2px 4px;
	border: 0;
	background: none;
	color: var(--ui-text-muted);
	font: inherit;
	font-size: 13px;
	text-align: left;
	cursor: pointer;
}

#user-actions-settings .user-action-networks-add:hover,
#user-actions-settings .user-action-networks-add:focus-visible {
	color: var(--body-color);
}

#user-actions-settings .user-action-insert {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 6px;
}

#user-actions-settings .user-action-insert-btn {
	padding: 2px 8px;
	border: 0;
	border-radius: 999px;
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
	font-family: var(--font-family-mono);
	font-size: 13px;
	cursor: pointer;
}

#user-actions-settings .user-action-insert-btn:hover,
#user-actions-settings .user-action-insert-btn:focus-visible {
	background: color-mix(in srgb, var(--button-color) 30%, var(--window-bg-color));
}

#user-actions-settings .user-action-step {
	margin-top: 10px;
	padding-left: var(--space-2);
	border-left: 2px solid var(--body-color-muted);
}

#user-actions-settings .user-action-step .ui-row-actions {
	margin-top: 6px;
}

#user-actions-settings .user-action-preview-lines {
	margin: 6px 0 0;
	padding-left: 18px;
	word-break: break-word;
}

#user-actions-settings .user-action-form-btns {
	margin-top: 14px;
}
</style>

<script lang="ts">
import {computed, defineComponent, type PropType, reactive, ref} from "vue";
import {useStore} from "../../js/store";
import TemplateInput from "./TemplateInput.vue";
import eventbus from "../../js/eventbus";
import type {ContextMenuItem} from "../../js/helpers/contextMenu";
import {previewContext, sendLines} from "../../js/userActions";
import type {UserAction, UserActionStep} from "../../../shared/userActions";

type NetworkChoice = {uuid: string; name: string};
// A send step's fields as strings, so the inputs can bind to them
type FormStep = UserActionStep & {to?: string; text?: string};
type FormAction = UserAction & {steps: FormStep[]};

// The add/edit form for one user action, shown where its row was
type Insertable = {insert: (text: string) => void};

const placeholderHelp = [
	{name: "{nick}", title: "The nick you right-clicked"},
	{name: "{me}", title: "Your nick on that network"},
	{name: "{channel}", title: "The channel you right-clicked in"},
	{name: "{network}", title: "The network's name"},
];

export default defineComponent({
	name: "UserActionForm",
	components: {TemplateInput},
	props: {
		draft: {type: Object as PropType<UserAction>, required: true},
		networks: {type: Array as PropType<NetworkChoice[]>, required: true},
		error: {type: String, default: ""},
	},
	emits: {
		save: (action: UserAction) => Boolean(action),
		cancel: () => true,
	},
	setup(props, {emit}) {
		const store = useStore();
		const form = reactive<FormAction>(JSON.parse(JSON.stringify(props.draft)) as FormAction);

		for (const step of form.steps) {
			if (step.kind === "send") {
				step.to = typeof step.to === "string" ? step.to : "";
				step.text = typeof step.text === "string" ? step.text : "";
			}
		}

		// Empty means every network
		const picked = ref<string[]>([...form.networks]);
		const prefix = `user-action-${form.id}`;
		const ids = {
			prefix,
			label: `${prefix}-label`,
			network: `${prefix}-network`,
			nick: `${prefix}-nick`,
		};

		// A network since removed stays as a chip until it's taken out
		const pickedChoices = computed<NetworkChoice[]>(() =>
			picked.value.map(
				(uuid) =>
					props.networks.find((network) => network.uuid === uuid) ?? {
						uuid,
						name: "Removed network",
					}
			)
		);
		const unpicked = computed(() =>
			props.networks.filter((network) => !picked.value.includes(network.uuid))
		);

		const pick = (uuid: string) => {
			if (uuid && !picked.value.includes(uuid)) {
				picked.value = [...picked.value, uuid];
			}
		};

		// The app's own menu, so the list follows the theme
		const openNetworkMenu = (event: MouseEvent) => {
			const items: ContextMenuItem[] = unpicked.value.map((network) => ({
				label: network.name,
				type: "item",
				class: "network",
				action: () => pick(network.uuid),
			}));
			eventbus.emit("contextmenu:items", {event, items});
		};

		const unpick = (uuid: string) => {
			picked.value = picked.value.filter((p) => p !== uuid);
		};

		const active = store.state.activeChannel;
		const previewNick = ref("nick");

		const previewLines = computed(() =>
			sendLines(
				form,
				previewContext(previewNick.value, active, store.state.networks, picked.value)
			)
		);

		// The field the insert buttons write into: the last one focused
		const fields = new Map<string, Insertable>();
		const activeField = ref("lines-0");

		const setField = (key: string, el: unknown) => {
			if (el) {
				fields.set(key, el as Insertable);
			} else {
				fields.delete(key);
			}
		};

		const insert = (text: string) => {
			(fields.get(activeField.value) ?? fields.get("lines-0") ?? fields.get("label"))?.insert(
				text
			);
		};

		const addStep = () => {
			form.steps.push({kind: "send", to: "", text: ""});
		};

		const submit = () => {
			emit("save", {...form, networks: [...picked.value]});
		};

		return {
			activeField,
			addStep,
			insert,
			placeholderHelp,
			setField,
			form,
			ids,
			pick,
			picked,
			pickedChoices,
			previewLines,
			previewNick,
			submit,
			openNetworkMenu,
			unpick,
			unpicked,
		};
	},
});
</script>
