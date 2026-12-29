<template>
	<div class="ua-editor" @keydown.esc.stop.prevent="$emit('cancel')">
		<section id="section-action">
			<h2>Action</h2>
			<div class="connect-row">
				<label :for="ids.label">Label</label>
				<TemplateInput
					:id="ids.label"
					:ref="(el) => setField('label', el)"
					v-model="form.label"
					class="ua-row-field"
					placeholder="Report {nick}"
					:suggestions="placeholderHelp"
					@focus="activeField = 'label'"
				/>
			</div>
			<div class="connect-row">
				<label :for="ids.network">Networks</label>
				<div class="ua-networks input ua-row-field">
					<span v-if="picked.length === 0" class="ua-chip ua-chip-all">All networks</span>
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
		</section>

		<section id="section-steps">
			<h2>Steps</h2>
			<div class="ua-steps-head">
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
				<label class="ua-preview-as">
					Preview as
					<input v-model="previewNick" type="text" class="input" autocomplete="off" />
					<span class="ua-preview-network">on {{ previewNetworkName }}</span>
				</label>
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
								placeholder="current channel"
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
							<li
								v-if="previews[index].skipped"
								class="ua-preview-note ua-preview-warn"
							>
								The target fills in empty, so this step sends nothing
							</li>
							<li
								v-else-if="previews[index].lines.length === 0"
								class="ua-preview-note"
							>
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
										line.kind === 'skip'
											? `You're not in ${previews[index].to} on ${previewNetworkName}`
											: undefined
									"
									>{{ previewTag[line.kind] }}</span><span
									class="ua-preview-text"
									>{{ line.text }}</span
								>
							</li>
						</ul>
					</template>
				</li>
			</ol>
			<button type="button" class="ua-add-step" @click="addStep">Add step</button>
		</section>
	</div>
</template>

<style>
#connect .ua-editor #section-steps {
	display: flex;
	flex-direction: column;
	gap: 14px;
	margin-top: 26px;
}

#connect .ua-editor #section-steps > h2 {
	margin-bottom: -4px;
}

#connect .ua-row-field {
	flex: 1;
	min-width: 0;
}

/* #connect gives every label a quarter of the row */
#connect .ua-editor .ua-preview-as,
#connect .ua-editor .ua-step-to-label {
	width: auto;
	padding: 0;
}

#connect .ua-field {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

#connect .ua-field-label {
	font-size: 13px;
	font-weight: 600;
	color: var(--ui-text-muted);
}

#connect .ua-editor .input {
	width: 100%;
	margin: 0;
}

#connect .ua-lines {
	font-family: var(--font-family-mono);
	font-size: 13px;
}

/* Networks */

#connect .ua-networks {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-height: 35px;
	height: auto;
	padding: 4px 6px;
}

/* "All networks" is the value when none is picked: a chip of its own kind */
#connect .ua-chip.ua-chip-all {
	padding: 2px 10px 2px 8px;
	gap: 6px;
	background: none;
	border: 1px solid color-mix(in srgb, var(--button-color) 55%, transparent);
	color: var(--body-color);
}

#connect .ua-chip.ua-chip-all::before {
	content: "\f0ac"; /* globe */
	font: normal normal 900 12px/1 "Font Awesome 7 Pro";
	color: var(--ui-surface-active-text);
}

#connect .ua-chip {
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

#connect .ua-chip-remove {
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

#connect .ua-chip-remove:hover {
	opacity: 1;
	background: color-mix(in srgb, currentcolor 15%, transparent);
}

#connect .ua-networks-add {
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

#connect .ua-networks-add:hover,
#connect .ua-networks-add:focus-visible {
	color: var(--body-color);
}

/* Steps */

#connect .ua-steps-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-top: 4px;
}

#connect .ua-preview-network {
	white-space: nowrap;
}

#connect .ua-preview-as {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#connect .ua-editor .ua-preview-as .input {
	width: 140px;
	height: 28px;
	min-height: 0;
	padding: 2px 8px;
	font-size: 13px;
}

#connect .ua-insert {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

#connect .ua-insert-btn {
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

#connect .ua-insert-btn:hover,
#connect .ua-insert-btn:focus-visible {
	border-style: solid;
	background: var(--ui-surface-active);
}

#connect .ua-steps {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin: 0;
	padding: 0;
	list-style: none;
	counter-reset: none;
}

#connect .ua-step {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px 12px;
	border: 1px solid var(--ui-border);
	border-radius: var(--radius-md);
	background: var(--ui-surface-soft);
}

#connect .ua-step-head {
	display: flex;
	align-items: center;
	gap: 8px;
}

#connect .ua-step-num {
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

#connect .ua-step-to-label {
	flex: none;
	margin: 0;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#connect .ua-step-to {
	flex: 1;
	min-width: 0;
}

#connect .ua-step-unsupported {
	flex: 1;
	font-size: 13px;
	color: var(--ui-text-muted);
}

#connect .ua-step-tools {
	display: flex;
	flex: none;
	gap: 2px;
}

#connect .ua-icon-btn {
	width: 28px;
	height: 28px;
	padding: 0;
	border: 0;
	border-radius: var(--radius-sm);
	background: none;
	color: var(--ui-text-muted);
	cursor: pointer;
}

#connect .ua-icon-btn:hover:not(:disabled),
#connect .ua-icon-btn:focus-visible {
	background: color-mix(in srgb, var(--body-color) 10%, transparent);
	color: var(--body-color);
}

#connect .ua-icon-btn:disabled {
	opacity: 0.3;
	cursor: default;
}

#connect .ua-icon-remove:hover:not(:disabled) {
	color: var(--ui-danger);
}

#connect .ua-icon-btn::before,
#connect .ua-chip-remove::before {
	font: normal normal 900 13px/1 "Font Awesome 7 Pro";
	-webkit-font-smoothing: antialiased;
}

#connect .ua-icon-up::before {
	content: "\f062"; /* arrow-up */
}

#connect .ua-icon-down::before {
	content: "\f063"; /* arrow-down */
}

#connect .ua-icon-remove::before,
#connect .ua-chip-remove::before {
	content: "\f00d"; /* xmark */
}

#connect .ua-chip-remove::before {
	font-size: 11px;
}

/* What a step sends, filled in */

#connect .ua-step-preview {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin: 0;
	padding: 0;
	list-style: none;
}

#connect .ua-preview-line {
	display: flex;
	align-items: baseline;
	gap: 8px;
	min-width: 0;
}

#connect .ua-preview-tag {
	flex: none;
	min-width: 52px;
	padding: 1px 6px;
	white-space: nowrap;
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--body-color) 8%, transparent);
	color: var(--ui-text-muted);
	font-size: 12px;
	text-align: center;
}

#connect .ua-preview-runs .ua-preview-tag {
	background: var(--ui-surface-active);
	color: var(--ui-surface-active-text);
}

#connect .ua-preview-skip .ua-preview-tag {
	background: color-mix(in srgb, var(--ui-danger) 18%, transparent);
	color: var(--ui-danger);
}

#connect .ua-preview-text {
	min-width: 0;
	font-family: var(--font-family-mono);
	font-size: 13px;
	overflow-wrap: anywhere;
}

#connect .ua-preview-note {
	font-size: 13px;
	color: var(--ui-text-muted);
}

#connect .ua-preview-warn {
	color: var(--ui-danger);
}

#connect .ua-add-step {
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

#connect .ua-add-step:hover,
#connect .ua-add-step:focus-visible {
	border-color: var(--button-color);
	color: var(--body-color);
}

#connect .ua-form-btns {
	margin-top: 4px;
}

@media screen and (width <= 480px) {
	#connect .ua-steps-head {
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
import {ChanType} from "../../../shared/types/chan";

type NetworkChoice = {uuid: string; name: string};
// A send step's fields as strings, so the inputs can bind to them
type FormStep = UserActionStep & {to?: string; text?: string};
type FormAction = UserAction & {steps: FormStep[]};

// The add/edit form for one user action, shown where its row was
type Insertable = {insert: (text: string) => void};

const previewTag: Record<PreviewLine["kind"], string> = {
	says: "says",
	runs: "runs",
	skip: "won't run",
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
	},
	emits: {
		cancel: () => true,
	},
	setup(props, {expose}) {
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
		const previewNick = ref("bob");

		// What each step sends, filled in for the preview nick
		// The network the preview is for: the open one, else the action's first
		const previewNetwork = computed(
			() =>
				active?.network ??
				store.state.networks.find((n) => n.uuid === picked.value[0]) ??
				store.state.networks[0]
		);
		const previewNetworkName = computed(() => previewNetwork.value?.name ?? "this network");

		const isOpen = (name: string) => {
			const lower = name.toLowerCase();
			return !!previewNetwork.value?.channels.some(
				(c) => c.type !== ChanType.LOBBY && c.name.toLowerCase() === lower
			);
		};

		const previews = computed(() => {
			const ctx = previewContext(
				previewNick.value,
				active,
				store.state.networks,
				picked.value
			);
			return form.steps.map((step) => stepPreview(step, ctx, isOpen));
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

		// The action as edited, for the window's Save
		const result = (): UserAction => ({...form, networks: [...picked.value]});
		expose({result});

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
			previewNetworkName,
			previews,
			previewNick,
			openNetworkMenu,
			unpick,
			unpicked,
		};
	},
});
</script>
