<template>
	<div class="user-action-editor" @keydown.esc.stop.prevent="$emit('cancel')">
		<label :for="ids.label" class="setting-row-text">
			<div class="setting-row-label">Label</div>
		</label>
		<input
			:id="ids.label"
			v-model="form.label"
			type="text"
			class="input"
			autocomplete="off"
			placeholder="Report {nick}"
		/>

		<div class="setting-row-text">
			<div class="setting-row-label">Networks</div>
		</div>
		<label class="user-action-check">
			<input v-model="allNetworks" type="checkbox" />
			All networks
		</label>
		<template v-if="!allNetworks">
			<label v-for="network in networkChoices" :key="network.uuid" class="user-action-check">
				<input v-model="picked" type="checkbox" :value="network.uuid" />
				{{ network.name }}
			</label>
		</template>

		<div class="setting-row-text">
			<div class="setting-row-label">Steps</div>
			<div class="setting-row-description">
				{nick}, {channel}, {me}, {network} and {tracker} are filled in. Commands like /msg
				and /quote work.
			</div>
		</div>
		<div v-for="(step, index) in form.steps" :key="index" class="user-action-step">
			<template v-if="step.kind === 'send'">
				<label :for="`${ids.prefix}-to-${index}`" class="setting-row-text">
					<div class="setting-row-label">To</div>
				</label>
				<input
					:id="`${ids.prefix}-to-${index}`"
					v-model="step.to"
					type="text"
					class="input"
					autocomplete="off"
					placeholder="this channel"
				/>
				<label :for="`${ids.prefix}-text-${index}`" class="setting-row-text">
					<div class="setting-row-label">Lines</div>
				</label>
				<textarea
					:id="`${ids.prefix}-text-${index}`"
					v-model="step.text"
					class="input user-action-lines"
					rows="3"
					placeholder="!report {nick}"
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

		<div v-if="error || localError" class="error">{{ localError || error }}</div>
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
	font-family: var(--font-family-monospace, monospace);
}

#user-actions-settings .user-action-check {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding-top: 6px;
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
import {sendLines} from "../../js/userActions";
import type {UserAction, UserActionStep} from "../../../shared/userActions";
import {ChanType} from "../../../shared/types/chan";

type NetworkChoice = {uuid: string; name: string};
// A send step's fields as strings, so the inputs can bind to them
type FormStep = UserActionStep & {to?: string; text?: string};
type FormAction = UserAction & {steps: FormStep[]};

// The add/edit form for one user action, shown where its row was
export default defineComponent({
	name: "UserActionForm",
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

		const allNetworks = ref(form.networks.length === 0);
		const picked = ref<string[]>([...form.networks]);
		const localError = ref("");
		const prefix = `user-action-${form.id}`;
		const ids = {prefix, label: `${prefix}-label`, nick: `${prefix}-nick`};

		// Networks since removed stay listed, and kept while ticked
		const networkChoices = computed<NetworkChoice[]>(() => [
			...props.networks,
			...form.networks
				.filter((uuid) => !props.networks.some((network) => network.uuid === uuid))
				.map((uuid) => ({uuid, name: "Removed network"})),
		]);

		const active = store.state.activeChannel;
		const previewNick = ref(active?.network.nick ?? "nick");

		const previewLines = computed(() =>
			sendLines(form, {
				nick: previewNick.value,
				tracker: null,
				channel:
					active && active.channel.type !== ChanType.LOBBY ? active.channel.name : "",
				me: active?.network.nick ?? "",
				network: active?.network.name ?? "",
			})
		);

		const addStep = () => {
			form.steps.push({kind: "send", to: "", text: ""});
		};

		const submit = () => {
			if (!allNetworks.value && picked.value.length === 0) {
				localError.value = "Pick a network, or choose All networks";
				return;
			}

			localError.value = "";
			emit("save", {...form, networks: allNetworks.value ? [] : [...picked.value]});
		};

		return {
			addStep,
			allNetworks,
			form,
			ids,
			localError,
			networkChoices,
			picked,
			previewLines,
			previewNick,
			submit,
		};
	},
});
</script>
