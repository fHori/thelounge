<template>
	<div
		ref="root"
		class="tracker-form"
		@keydown.enter.prevent="$emit('save', form)"
		@keydown.esc.stop.prevent="$emit('cancel')"
	>
		<template v-if="form.mode !== 'override'">
			<label :for="ids.name" class="setting-row-text">
				<div class="setting-row-label">Name</div>
			</label>
			<input
				:id="ids.name"
				v-model="form.name"
				type="text"
				class="input"
				autocomplete="off"
				:maxlength="limits.text"
				placeholder="e.g. My Tracker"
			/>

			<label :for="ids.network" class="setting-row-text">
				<div class="setting-row-label">Network</div>
			</label>
			<select :id="ids.network" v-model="form.network" class="input">
				<option v-if="!hostIsListed(form.network)" :value="form.network">
					{{ form.network ? "A network you are not on" : "Choose a network" }}
				</option>
				<option v-for="host in networkHosts" :key="host.host" :value="host.host">
					{{ host.label }}
				</option>
			</select>

			<label :for="ids.channels" class="setting-row-text">
				<div class="setting-row-label">Channels</div>
				<div class="setting-row-description">Leave empty for the whole network</div>
			</label>
			<input
				:id="ids.channels"
				v-model="form.channels"
				type="text"
				class="input"
				autocomplete="off"
				placeholder="Comma-separated, e.g.: #tracker, #tracker-help"
			/>
		</template>

		<label :for="ids.profileUrl" class="setting-row-text">
			<div class="setting-row-label">Profile address</div>
			<div class="setting-row-description">
				{nick} is replaced with the user's nick. Use {ident} instead where the tracker's IRC
				server puts the user id in the ident.
			</div>
		</label>
		<input
			:id="ids.profileUrl"
			v-model="form.profileUrl"
			type="url"
			class="input"
			autocomplete="off"
			:maxlength="limits.url"
			placeholder="https://tracker.example/users/{nick}"
		/>

		<label :for="ids.userHost" class="setting-row-text">
			<div class="setting-row-label">Users' hostname</div>
			<div class="setting-row-description">
				Optional, only used with {ident}: what the hostname of the tracker's users looks
				like, * for any text
			</div>
		</label>
		<input
			:id="ids.userHost"
			v-model="form.userHost"
			type="text"
			class="input"
			autocomplete="off"
			:maxlength="limits.text"
			placeholder="e.g. *.users.tracker.example"
		/>

		<div v-if="error" class="error">{{ error }}</div>

		<div class="ui-row-actions tracker-row-btns tracker-form-btns">
			<button type="button" class="btn btn-small" @click="$emit('save', form)">Save</button>
			<button type="button" class="btn btn-small" @click="$emit('cancel')">Cancel</button>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, onMounted, type PropType, reactive, ref} from "vue";
import {userTrackerLimits} from "../../../shared/trackers";

export type TrackerForm = {
	mode: "new" | "edit" | "override";
	// The entry being edited, by network and id
	original?: {network: string; id: string};
	id: string;
	name: string;
	network: string;
	channels: string;
	profileUrl: string;
	userHost: string;
};

export type NetworkHost = {host: string; label: string};

// The add/edit form for one tracker, shown where the tracker's row was
export default defineComponent({
	name: "TrackerForm",
	props: {
		initial: {type: Object as PropType<TrackerForm>, required: true},
		networkHosts: {type: Array as PropType<NetworkHost[]>, required: true},
		error: {type: String, default: ""},
	},
	emits: {
		save: (form: TrackerForm) => Boolean(form),
		cancel: () => true,
	},
	setup(props) {
		const root = ref<HTMLElement | null>(null);
		const form = reactive<TrackerForm>({...props.initial});
		const prefix = `tracker-${props.initial.mode}`;
		const ids = {
			name: `${prefix}-name`,
			network: `${prefix}-network`,
			channels: `${prefix}-channels`,
			profileUrl: `${prefix}-profile-url`,
			userHost: `${prefix}-user-host`,
		};

		const hostIsListed = (host: string) => props.networkHosts.some((h) => h.host === host);

		onMounted(() => {
			const el = root.value;

			if (!el) {
				return;
			}

			el.scrollIntoView({block: "nearest"});
			el.querySelector<HTMLInputElement>("input")?.focus({preventScroll: true});
		});

		return {root, form, ids, limits: userTrackerLimits, hostIsListed};
	},
});
</script>
