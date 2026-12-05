<template>
	<div class="bouncer-network-form" role="group" :aria-label="`Edit ${network.name}`">
		<div class="bouncer-network-form-title">{{ network.name }}</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('name')" class="setting-row-label">Name</label>
			</div>
			<input
				:id="id('name')"
				v-model.trim="form.name"
				type="text"
				class="input"
				maxlength="100"
			/>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('host')" class="setting-row-label">Server</label>
			</div>
			<div class="bouncer-server">
				<input
					:id="id('host')"
					v-model.trim="form.host"
					type="text"
					class="input"
					maxlength="255"
				/>
				<input
					:id="id('port')"
					v-model.trim="form.port"
					type="text"
					inputmode="numeric"
					class="input bouncer-port"
					aria-label="Port"
					:placeholder="form.tls ? '6697' : '6667'"
				/>
			</div>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('tls')" class="setting-row-label">Use TLS</label>
			</div>
			<div class="setting-toggle">
				<input :id="id('tls')" v-model="form.tls" type="checkbox" />
				<div class="toggle-track"><div class="toggle-thumb" /></div>
			</div>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('nick')" class="setting-row-label">Nick</label>
			</div>
			<input
				:id="id('nick')"
				v-model.trim="form.nick"
				type="text"
				class="input"
				maxlength="100"
				placeholder="Default"
			/>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('username')" class="setting-row-label">Username</label>
			</div>
			<input
				:id="id('username')"
				v-model.trim="form.username"
				type="text"
				class="input"
				maxlength="100"
				placeholder="Default"
			/>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('realname')" class="setting-row-label">Real name</label>
			</div>
			<input
				:id="id('realname')"
				v-model.trim="form.realname"
				type="text"
				class="input"
				maxlength="300"
				placeholder="Default"
			/>
		</div>
		<div class="setting-row">
			<div class="setting-row-text">
				<label :for="id('password')" class="setting-row-label">Server password</label>
			</div>
			<RevealPassword v-slot:default="slotProps" class="password-container">
				<input
					:id="id('password')"
					v-model="form.password"
					:type="slotProps.isVisible ? 'text' : 'password'"
					class="input"
					placeholder="Unchanged"
					maxlength="300"
				/>
			</RevealPassword>
		</div>
		<div class="setting-action-row bouncer-form-actions">
			<span class="bouncer-spacer" />
			<div v-if="errorMessage" class="feedback error" role="alert">
				{{ errorMessage }}
			</div>
			<button type="button" class="btn btn-small" @click="$emit('close')">Cancel</button>
			<button type="button" class="btn btn-small" :disabled="submitting" @click="onSubmit">
				Save
			</button>
		</div>
	</div>
</template>

<style>
#bouncer-settings .bouncer-network-form {
	padding: 4px 0 8px;
}

#bouncer-settings .bouncer-network-form-title {
	font-size: 14px;
	font-weight: 600;
	padding: 6px 0 2px;
}
</style>

<script lang="ts">
import {defineComponent, onBeforeUnmount, onMounted, PropType, reactive, ref} from "vue";
import RevealPassword from "../RevealPassword.vue";
import socket from "../../js/socket";
import type {
	BouncerChangeNetworkData,
	BouncerDiscoveredNetwork,
	SharedBouncer,
} from "../../../shared/types/bouncer";

type Fields = {
	name: string;
	host: string;
	port: string;
	tls: boolean;
	nick: string;
	username: string;
	realname: string;
};

export default defineComponent({
	name: "BouncerNetworkForm",
	components: {
		RevealPassword,
	},
	props: {
		bouncer: {type: Object as PropType<SharedBouncer>, required: true},
		network: {type: Object as PropType<BouncerDiscoveredNetwork>, required: true},
	},
	emits: ["close"],
	setup(props, {emit}) {
		const initial: Fields = {
			name: props.network.name,
			host: props.network.host ?? "",
			port: props.network.port ? String(props.network.port) : "",
			tls: props.network.tls ?? true,
			nick: props.network.nick ?? "",
			username: props.network.username ?? "",
			realname: props.network.realname ?? "",
		};
		const form = reactive({...initial, password: ""});
		const submitting = ref(false);
		const errorMessage = ref("");

		const id = (field: string) =>
			`bouncer-net-edit-${props.bouncer.uuid}-${props.network.netId}-${field}`;

		const isThis = (data: {uuid?: string; netId?: string}) =>
			data.uuid === props.bouncer.uuid && data.netId === props.network.netId;

		const onChanged = (data: {uuid: string; netId: string}) => {
			if (isThis(data)) {
				submitting.value = false;
				emit("close");
			}
		};

		const onError = (data: {uuid?: string; netId?: string; message: string}) => {
			if (isThis(data)) {
				submitting.value = false;
				errorMessage.value = data.message;
			}
		};

		onMounted(() => {
			socket.on("bouncer:network-changed", onChanged);
			socket.on("bouncer:error", onError);
		});

		onBeforeUnmount(() => {
			socket.off("bouncer:network-changed", onChanged);
			socket.off("bouncer:error", onError);
		});

		const onSubmit = () => {
			errorMessage.value = "";

			if (!form.name) {
				errorMessage.value = "You must specify a network name.";
				return;
			}

			if (!form.host) {
				errorMessage.value = "You must specify a server hostname.";
				return;
			}

			if (form.port !== "") {
				const port = Number(form.port);

				if (!Number.isInteger(port) || port < 1 || port > 65535) {
					errorMessage.value = "Port must be between 1 and 65535.";
					return;
				}
			}

			const changes: BouncerChangeNetworkData = {
				bouncerUuid: props.bouncer.uuid,
				netId: props.network.netId,
			};
			let changed = false;

			for (const key of Object.keys(initial) as Array<keyof Fields>) {
				if (form[key] !== initial[key]) {
					(changes as Record<string, unknown>)[key] = form[key];
					changed = true;
				}
			}

			if (form.password) {
				changes.password = form.password;
				changed = true;
			}

			if (!changed) {
				emit("close");
				return;
			}

			submitting.value = true;
			socket.emit("bouncer:change-network", changes);
		};

		return {form, submitting, errorMessage, id, onSubmit};
	},
});
</script>
