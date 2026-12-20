<template>
	<div class="ua-editor" @keydown.esc.stop.prevent="$emit('cancel')">
		<div class="ua-field">
			<label :for="ids.label" class="ua-field-label">Label</label>
			<TemplateInput
				:id="ids.label"
				:ref="(el) => setField('label', el)"
				v-model="form.label"
				placeholder="Report {nick}"
				:suggestions="placeholderHelp"
				@focus="activeField = 'label'"
			/>
		</div>

		<div class="ua-field">
			<label :for="ids.network" class="ua-field-label">Networks</label>
			<div class="ua-networks input">
				<span v-if="picked.length === 0" class="ua-networks-all">All networks</span>
				<span v-for="choice in pickedChoices" :key="choice.uuid" class="ua-chip">
					{{ choice.name }}
					<button
						type="button"
						class="ua-chip-remove"
						:aria-label="`Remove ${choice.name}`"
						@click="unpick(choice.uuid)"
					/>
				</span>
				<button
					v-if="unpicked.length > 0"
					:id="ids.network"
					type="button"
					class="ua-networks-add"
					@click="openNetworkMenu"
				>
					Add network…
				</button>
			</div>
		</div>

		<div class="ua-steps-head">
			<span class="ua-field-label">Steps</span>
			<label class="ua-preview-as">
				Preview as
				<input v-model="previewNick" type="text" class="input" autocomplete="off" />
			</label>
		</div>
		<div class="ua-insert" aria-label="Insert a placeholder">
			<button
				v-for="p in placeholderHelp"
				:key="p.name"
				type="button"
				class="ua-insert-btn"
				:title="p.title"
				@mousedown.prevent
				@click="insert(p.name)"
			>
				{{ p.name }}
			</button>
		</div>

		<ol class="ua-steps">
			<li v-for="(step, index) in form.steps" :key="index" class="ua-step">
				<div class="ua-step-head">
					<span class="ua-step-num">{{ index + 1 }}</span>
					<template v-if="step.kind === 'send'">
						<label :for="`${ids.prefix}-to-${index}`" class="ua-step-to-label"
							>to</label
						>
						<TemplateInput
							:id="`${ids.prefix}-to-${index}`"
							:ref="(el) => setField(`to-${index}`, el)"
							v-model="step.to"
							class="ua-step-to"
							placeholder="this channel"
							:suggestions="placeholderHelp"
							@focus="activeField = `to-${index}`"
						/>
					</template>
					<span v-else class="ua-step-unsupported">Unsupported step</span>
					<div class="ua-step-tools">
						<button
							type="button"
							class="ua-icon-btn ua-icon-up"
							title="Move up"
							aria-label="Move step up"
							:disabled="index === 0"
							@click="moveStep(index, -1)"
						/>
						<button
							type="button"
							class="ua-icon-btn ua-icon-down"
							title="Move down"
							aria-label="Move step down"
							:disabled="index === form.steps.length - 1"
							@click="moveStep(index, 1)"
						/>
						<button
							type="button"
							class="ua-icon-btn ua-icon-remove"
							title="Remove step"
							aria-label="Remove step"
							@click="form.steps.splice(index, 1)"
						/>
					</div>
				</div>

				<template v-if="step.kind === 'send'">
					<TemplateInput
						:id="`${ids.prefix}-text-${index}`"
						:ref="(el) => setField(`lines-${index}`, el)"
						v-model="step.text"
						multiline
						field-class="ua-lines"
						:placeholder="index === 0 ? '!report {nick}' : ''"
						aria-label="Lines"
						:suggestions="placeholderHelp"
						@focus="activeField = `lines-${index}`"
					/>
					<ul class="ua-step-preview" aria-label="Preview">
						<li v-if="previews[index].skipped" class="ua-preview-note ua-preview-warn">
							The target fills in empty, so this step sends nothing
						</li>
						<li v-else-if="previews[index].lines.length === 0" class="ua-preview-note">
							Nothing to send
						</li>
						<li
							v-for="(line, i) in previews[index].lines"
							:key="i"
							:class="['ua-preview-line', `ua-preview-${line.kind}`]"
						>
							<span
								class="ua-preview-tag"
								:title="
									line.kind === 'astext'
										? 'Sent to another target as plain text, not run'
										: undefined
								"
								>{{ previewTag[line.kind] }}</span><span class="ua-preview-text">{{
								line.text
							}}</span>
						</li>
					</ul>
				</template>
			</li>
		</ol>
		<button type="button" class="ua-add-step" @click="addStep">Add step</button>

		<div v-if="error" class="error">{{ error }}</div>
		<div class="ui-row-actions ua-form-btns">
			<button type="button" class="btn btn-small" @click="submit">Save</button>
			<button type="button" class="btn btn-small" @click="$emit('cancel')">Cancel</button>
		</div>
	</div>
</template>

<style>
#user-actions-settings .ua-editor {
	display: flex;
	flex-direction: column;
	gap: 14px;
	padding: 6px 0 4px;
}

#user-actions-settings .ua-field {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

#user-actions-settings .ua-field-label {
	font-size: 13px;
	font-weight: 600;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-editor .input {
	width: 100%;
	margin: 0;
}

#user-actions-settings .ua-lines {
	font-family: var(--font-family-mono);
	font-size: 13px;
}

/* Networks */

#user-actions-settings .ua-networks {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-height: 35px;
	height: auto;
	padding: 4px 6px;
}

#user-actions-settings .ua-networks-all {
	padding: 0 4px;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-chip {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 2px 2px 2px 10px;
	border-radius: var(--radius-pill);
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
	font-size: 13px;
	line-height: 1.4;
}

#user-actions-settings .ua-chip-remove {
	width: 20px;
	height: 20px;
	padding: 0;
	border: 0;
	border-radius: 50%;
	background: none;
	color: inherit;
	cursor: pointer;
	opacity: 0.7;
}

#user-actions-settings .ua-chip-remove:hover {
	opacity: 1;
	background: color-mix(in srgb, currentcolor 15%, transparent);
}

#user-actions-settings .ua-networks-add {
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

#user-actions-settings .ua-networks-add:hover,
#user-actions-settings .ua-networks-add:focus-visible {
	color: var(--body-color);
}

/* Steps */

#user-actions-settings .ua-steps-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-top: 4px;
}

#user-actions-settings .ua-preview-as {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-editor .ua-preview-as .input {
	width: 140px;
	height: 28px;
	min-height: 0;
	padding: 2px 8px;
	font-size: 13px;
}

#user-actions-settings .ua-insert {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: -6px;
}

#user-actions-settings .ua-insert-btn {
	padding: 2px 10px;
	border: 1px dashed color-mix(in srgb, var(--button-color) 45%, transparent);
	border-radius: var(--radius-pill);
	background: none;
	color: var(--ui-surface-active-text);
	font-family: var(--font-family-mono);
	font-size: 12px;
	line-height: 1.6;
	cursor: pointer;
}

#user-actions-settings .ua-insert-btn:hover,
#user-actions-settings .ua-insert-btn:focus-visible {
	border-style: solid;
	background: var(--ui-surface-active);
}

#user-actions-settings .ua-steps {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin: 0;
	padding: 0;
	list-style: none;
	counter-reset: none;
}

#user-actions-settings .ua-step {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px 12px;
	border: 1px solid var(--ui-border);
	border-radius: var(--radius-md);
	background: var(--ui-surface-soft);
}

#user-actions-settings .ua-step-head {
	display: flex;
	align-items: center;
	gap: 8px;
}

#user-actions-settings .ua-step-num {
	display: inline-grid;
	place-items: center;
	flex: none;
	width: 22px;
	height: 22px;
	border-radius: 50%;
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
	font-size: 12px;
	font-weight: 700;
}

#user-actions-settings .ua-step-to-label {
	flex: none;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-step-to {
	flex: 1;
	min-width: 0;
}

#user-actions-settings .ua-step-unsupported {
	flex: 1;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-step-tools {
	display: flex;
	flex: none;
	gap: 2px;
}

#user-actions-settings .ua-icon-btn {
	width: 28px;
	height: 28px;
	padding: 0;
	border: 0;
	border-radius: var(--radius-sm);
	background: none;
	color: var(--ui-text-muted);
	cursor: pointer;
}

#user-actions-settings .ua-icon-btn:hover:not(:disabled),
#user-actions-settings .ua-icon-btn:focus-visible {
	background: color-mix(in srgb, var(--body-color) 10%, transparent);
	color: var(--body-color);
}

#user-actions-settings .ua-icon-btn:disabled {
	opacity: 0.3;
	cursor: default;
}

#user-actions-settings .ua-icon-remove:hover:not(:disabled) {
	color: var(--ui-danger);
}

#user-actions-settings .ua-icon-btn::before,
#user-actions-settings .ua-chip-remove::before {
	font: normal normal 900 13px/1 "Font Awesome 7 Pro";
	-webkit-font-smoothing: antialiased;
}

#user-actions-settings .ua-icon-up::before {
	content: "\f062"; /* arrow-up */
}

#user-actions-settings .ua-icon-down::before {
	content: "\f063"; /* arrow-down */
}

#user-actions-settings .ua-icon-remove::before,
#user-actions-settings .ua-chip-remove::before {
	content: "\f00d"; /* xmark */
}

#user-actions-settings .ua-chip-remove::before {
	font-size: 11px;
}

/* What a step sends, filled in */

#user-actions-settings .ua-step-preview {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin: 0;
	padding: 0;
	list-style: none;
}

#user-actions-settings .ua-preview-line {
	display: flex;
	align-items: baseline;
	gap: 8px;
	min-width: 0;
}

#user-actions-settings .ua-preview-tag {
	flex: none;
	width: 52px;
	padding: 1px 0;
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--body-color) 8%, transparent);
	color: var(--ui-text-muted);
	font-size: 12px;
	text-align: center;
}

#user-actions-settings .ua-preview-runs .ua-preview-tag {
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
}

#user-actions-settings .ua-preview-astext .ua-preview-tag {
	background: color-mix(in srgb, var(--ui-danger) 18%, transparent);
	color: var(--ui-danger);
}

#user-actions-settings .ua-preview-text {
	min-width: 0;
	font-family: var(--font-family-mono);
	font-size: 13px;
	overflow-wrap: anywhere;
}

#user-actions-settings .ua-preview-note {
	font-size: 13px;
	color: var(--ui-text-muted);
}

#user-actions-settings .ua-preview-warn {
	color: var(--ui-danger);
}

#user-actions-settings .ua-add-step {
	align-self: flex-start;
	padding: 6px 12px;
	border: 1px dashed var(--ui-border);
	border-radius: var(--radius-md);
	background: none;
	color: var(--ui-text-muted);
	font: inherit;
	font-size: 13px;
	cursor: pointer;
	margin-top: -4px;
}

#user-actions-settings .ua-add-step:hover,
#user-actions-settings .ua-add-step:focus-visible {
	border-color: var(--button-color);
	color: var(--body-color);
}

#user-actions-settings .ua-form-btns {
	margin-top: 4px;
}

@media screen and (width <= 480px) {
	#user-actions-settings .ua-steps-head {
		flex-wrap: wrap;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, type PropType, reactive, ref} from "vue";
import {useStore} from "../../js/store";
import TemplateInput from "./TemplateInput.vue";
import eventbus from "../../js/eventbus";
import type {ContextMenuItem} from "../../js/helpers/contextMenu";
import {previewContext, stepPreview, type PreviewLine} from "../../js/userActions";
import type {UserAction, UserActionStep} from "../../../shared/userActions";

type NetworkChoice = {uuid: string; name: string};
// A send step's fields as strings, so the inputs can bind to them
type FormStep = UserActionStep & {to?: string; text?: string};
type FormAction = UserAction & {steps: FormStep[]};

// The add/edit form for one user action, shown where its row was
type Insertable = {insert: (text: string) => void};

const previewTag: Record<PreviewLine["kind"], string> = {
	says: "says",
	runs: "runs",
	astext: "as text",
};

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

		// What each step sends, filled in for the preview nick
		const previews = computed(() => {
			const ctx = previewContext(
				previewNick.value,
				active,
				store.state.networks,
				picked.value
			);
			return form.steps.map((step) => stepPreview(step, ctx));
		});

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

		const moveStep = (index: number, by: number) => {
			const [step] = form.steps.splice(index, 1);
			form.steps.splice(index + by, 0, step);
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
			moveStep,
			previewTag,
			previews,
			previewNick,
			submit,
			openNetworkMenu,
			unpick,
			unpicked,
		};
	},
});
</script>
