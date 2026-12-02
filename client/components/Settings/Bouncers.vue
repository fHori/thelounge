<template>
	<div id="bouncer-settings" @change.stop>
		<h1 class="settings-page-title">Bouncers</h1>
		<p class="settings-page-intro">
			Connect a Soju or ZNC (1.10+ with <code>znc-ircv3</code>) bouncer once to discover its
			IRC networks — auto-sync everything or choose which networks to add.
		</p>

		<SettingCard title="Configured bouncers">
			<div v-if="bouncers.length === 0" class="setting-section-intro">
				You have not added any bouncers yet.
			</div>
			<div v-for="bouncer in bouncers" :key="bouncer.uuid" class="bouncer-entry">
				<div class="setting-row bouncer-row">
					<div class="setting-row-text">
						<div class="setting-row-label bouncer-row-header">
							<span>{{ bouncer.name }}</span>
							<span :class="['bouncer-status', `status-${bouncer.status}`]">
								{{ statusLabel(bouncer.status) }}
							</span>
							<span class="bouncer-net-count">
								<template
									v-if="
										bouncer.syncMode === 'manual' &&
										bouncer.discoveredNetworks.length > 0
									"
								>
									{{ bouncer.networkCount }} /
									{{ bouncer.discoveredNetworks.length }} networks
								</template>
								<template v-else>
									{{ bouncer.networkCount }}
									{{ bouncer.networkCount === 1 ? "network" : "networks" }}
								</template>
							</span>
						</div>
						<div class="setting-row-description">
							<span v-if="!config?.lockNetwork">
								{{ bouncer.host }}:{{ bouncer.port }} ·
							</span>
							<span>{{ bouncer.username }}@{{ bouncer.clientId }}</span>
							<span> · {{ bouncer.authMethod.toUpperCase() }}</span>
							<span>
								· {{ bouncer.syncMode === "manual" ? "Manual" : "Auto-sync" }}
							</span>
						</div>
						<div v-if="bouncer.error" class="setting-row-description bouncer-error">
							{{ bouncer.error }}
						</div>
					</div>
					<div class="bouncer-row-btns">
						<button type="button" class="btn btn-small" @click="startEdit(bouncer)">
							Edit
						</button>
						<button
							type="button"
							class="btn btn-small btn-danger"
							@click="confirmRemove(bouncer)"
						>
							Remove
						</button>
					</div>
				</div>
				<div
					v-if="bouncer.syncMode === 'manual' && bouncer.status === 'connected'"
					class="bouncer-discovered-list"
				>
					<div class="bouncer-discovered-title">Discovered networks</div>
					<div
						v-if="bouncer.discoveredNetworks.length === 0"
						class="bouncer-discovered-empty"
					>
						No networks on this bouncer yet. Add one from the Connect screen.
					</div>
					<div
						v-for="net in bouncer.discoveredNetworks"
						:key="net.netId"
						class="bouncer-discovered-item"
					>
						<div class="bouncer-discovered-info">
							<span class="bouncer-discovered-name">{{ net.name }}</span>
							<span v-if="net.host" class="bouncer-discovered-meta">
								{{ net.host }}<template v-if="net.port">:{{ net.port }}</template>
							</span>
							<span v-if="net.state" class="bouncer-discovered-meta">
								· {{ net.state }}
							</span>
						</div>
						<button
							v-if="net.added"
							type="button"
							class="btn btn-small"
							@click="detachDiscovered(bouncer.uuid, net.netId)"
						>
							Remove
						</button>
						<button
							v-else
							type="button"
							class="btn btn-small"
							@click="attachDiscovered(bouncer.uuid, net.netId)"
						>
							Add
						</button>
					</div>
				</div>
			</div>
			<div v-if="!showForm" class="setting-action-row">
				<button type="button" class="btn btn-small" @click="openNew">Add a bouncer</button>
			</div>
		</SettingCard>

		<SettingCard
			v-if="showForm"
			:title="editingUuid ? `Edit ${form.name || 'bouncer'}` : 'Add a bouncer'"
		>
			<div @keydown.enter.prevent="onSubmit">
				<div v-if="!config?.lockNetwork" class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-name" class="setting-row-label">Name</label>
					</div>
					<input
						id="bouncer-name"
						v-model.trim="form.name"
						type="text"
						class="input"
						maxlength="100"
						placeholder="e.g. My Soju Bouncer"
					/>
				</div>

				<div v-if="!config?.lockNetwork" class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-host" class="setting-row-label">Server</label>
					</div>
					<div class="bouncer-server-wrap">
						<input
							id="bouncer-host"
							v-model.trim="form.host"
							type="text"
							class="input bouncer-host-input"
							aria-label="Bouncer server address"
							maxlength="255"
							placeholder="bouncer.example.com"
						/>
						<span class="bouncer-port-sep">:</span>
						<input
							id="bouncer-port"
							v-model.number="form.port"
							type="number"
							min="1"
							max="65535"
							class="input bouncer-port-input"
							aria-label="Bouncer server port"
						/>
					</div>
				</div>

				<div v-if="!config?.lockNetwork" class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-tls" class="setting-row-label">
							Use secure connection (TLS)
						</label>
					</div>
					<div class="setting-toggle">
						<input id="bouncer-tls" v-model="form.tls" type="checkbox" />
						<div class="toggle-track"><div class="toggle-thumb" /></div>
					</div>
				</div>

				<div v-if="!config?.lockNetwork" class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-reject-unauthorized" class="setting-row-label">
							Only allow trusted certificates
						</label>
					</div>
					<div class="setting-toggle">
						<input
							id="bouncer-reject-unauthorized"
							v-model="form.rejectUnauthorized"
							type="checkbox"
						/>
						<div class="toggle-track"><div class="toggle-thumb" /></div>
					</div>
				</div>

				<div class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-username" class="setting-row-label">Username</label>
					</div>
					<input
						id="bouncer-username"
						v-model.trim="form.username"
						type="text"
						class="input"
						maxlength="100"
					/>
				</div>

				<div class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-password" class="setting-row-label">Password</label>
					</div>
					<RevealPassword v-slot:default="slotProps" class="password-container">
						<input
							id="bouncer-password"
							v-model="form.password"
							:type="slotProps.isVisible ? 'text' : 'password'"
							class="input"
							:placeholder="
								editingUuid
									? 'Leave blank to keep existing password'
									: 'Bouncer password'
							"
							maxlength="300"
						/>
					</RevealPassword>
				</div>

				<div class="setting-row">
					<div class="setting-row-text">
						<span id="label-bouncer-auth" class="setting-row-label">
							Authentication
						</span>
					</div>
					<div
						class="setting-choice"
						role="radiogroup"
						aria-labelledby="label-bouncer-auth"
					>
						<label>
							<input v-model="form.authMethod" type="radio" value="sasl" />
							<span>SASL PLAIN</span>
						</label>
						<label>
							<input v-model="form.authMethod" type="radio" value="pass" />
							<span>PASS</span>
						</label>
					</div>
				</div>

				<div class="setting-row">
					<div class="setting-row-text">
						<span id="label-bouncer-sync-mode" class="setting-row-label">Networks</span>
						<div class="setting-row-description">
							<template v-if="form.syncMode === 'manual'">
								Discover networks from this bouncer and let you choose which ones to
								add.
							</template>
							<template v-else>
								Automatically add, rename, and remove networks synced by this
								bouncer.
							</template>
						</div>
					</div>
					<div
						class="setting-choice"
						role="radiogroup"
						aria-labelledby="label-bouncer-sync-mode"
					>
						<label>
							<input v-model="form.syncMode" type="radio" value="auto" />
							<span>Auto-sync all</span>
						</label>
						<label>
							<input v-model="form.syncMode" type="radio" value="manual" />
							<span>Choose from list</span>
						</label>
					</div>
				</div>

				<div class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-client-id" class="setting-row-label">Client ID</label
						><SettingHelp
							text="Appended as username@clientId so per-client playback and read positions stay separate from your other devices."
							:open="clientIdHelp"
							@toggle="clientIdHelp = !clientIdHelp"
						/>
						<div v-if="clientIdHelp" class="setting-row-description">
							Appended as <code>username@clientId</code> so per-client playback and
							read positions stay separate from your other devices.
						</div>
					</div>
					<input
						id="bouncer-client-id"
						v-model.trim="form.clientId"
						type="text"
						class="input"
						maxlength="64"
						placeholder="thelounge"
					/>
				</div>

				<div class="setting-action-row">
					<div class="setting-row-text">
						<div v-if="errorMessage" class="feedback error">{{ errorMessage }}</div>
					</div>
					<div class="bouncer-form-btns">
						<button
							v-if="editingUuid || bouncers.length > 0"
							type="button"
							class="btn btn-small"
							@click="cancelForm"
						>
							Cancel
						</button>
						<button
							type="button"
							class="btn btn-small"
							:disabled="submitting"
							@click="onSubmit"
						>
							{{ editingUuid ? "Save bouncer" : "Connect bouncer" }}
						</button>
					</div>
				</div>
			</div>
		</SettingCard>
	</div>
</template>

<style>
#bouncer-settings .bouncer-row-header {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 8px;
}

#bouncer-settings .bouncer-status {
	font-size: 11px;
	font-weight: 600;
	padding: 1px 7px;
	border-radius: 999px;
	background: var(--settings-soft);
	border: 1px solid var(--settings-line);
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-status.status-connected {
	color: var(--button-color);
	border-color: color-mix(in srgb, var(--button-color) 40%, var(--settings-line));
}

#bouncer-settings .bouncer-status.status-error {
	color: var(--error-color, #e05252);
	border-color: color-mix(in srgb, var(--error-color, #e05252) 45%, var(--settings-line));
}

#bouncer-settings .bouncer-net-count {
	font-size: 12px;
	font-weight: 400;
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-error {
	color: var(--error-color, #e05252);
}

#bouncer-settings .bouncer-row-btns,
#bouncer-settings .bouncer-form-btns {
	display: flex;
	gap: 8px;
	flex: none;
}

#bouncer-settings .bouncer-entry {
	border-bottom: 1px solid var(--settings-line);
}

#bouncer-settings .bouncer-entry:last-of-type {
	border-bottom: none;
}

#bouncer-settings .bouncer-entry > .bouncer-row {
	border-bottom: none;
}

#bouncer-settings .bouncer-discovered-list {
	margin: 0 18px 14px;
	padding: 10px 12px;
	border-radius: 6px;
	background: var(--settings-soft);
	border: 1px solid var(--settings-line);
}

#bouncer-settings .bouncer-discovered-title {
	font-size: 11px;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--body-color-muted);
	margin-bottom: 8px;
}

#bouncer-settings .bouncer-discovered-empty {
	font-size: 13px;
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-discovered-item {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 6px 0;
	border-top: 1px solid var(--settings-line);
}

#bouncer-settings .bouncer-discovered-item:first-of-type {
	border-top: none;
}

#bouncer-settings .bouncer-discovered-info {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}

#bouncer-settings .bouncer-discovered-name {
	font-size: 13px;
	font-weight: 600;
	color: var(--body-color);
}

#bouncer-settings .bouncer-discovered-meta {
	font-size: 12px;
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-discovered-item .btn {
	margin: 0;
	flex: none;
}

#bouncer-settings .bouncer-server-wrap {
	display: flex;
	align-items: center;
	gap: 6px;
	width: 300px;
	flex: none;
}

#bouncer-settings .bouncer-host-input {
	flex: 1 1 auto;
	min-width: 0;
	margin: 0;
}

#bouncer-settings .bouncer-port-sep {
	color: var(--body-color-muted);
	flex: none;
}

#bouncer-settings .bouncer-port-input {
	width: 72px;
	flex: none;
	margin: 0;
}

@media screen and (width <= 768px) {
	#bouncer-settings .bouncer-server-wrap {
		width: 100%;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import SettingCard from "./SettingCard.vue";
import SettingHelp from "./SettingHelp.vue";
import RevealPassword from "../RevealPassword.vue";
import eventbus from "../../js/eventbus";
import socket from "../../js/socket";
import {useStore} from "../../js/store";
import type {
	BouncerAuthMethod,
	BouncerStatus,
	BouncerSyncMode,
	SharedBouncer,
} from "../../../shared/types/bouncer";

export default defineComponent({
	name: "BouncerSettings",
	components: {
		SettingCard,
		SettingHelp,
		RevealPassword,
	},
	setup() {
		const route = useRoute();
		const router = useRouter();
		const store = useStore();
		const config = computed(() => store.state.serverConfiguration);
		const bouncers = computed(() => store.state.bouncers);

		const showForm = ref(bouncers.value.length === 0);
		const editingUuid = ref("");
		const submitting = ref(false);
		const errorMessage = ref("");
		const clientIdHelp = ref(false);

		const form = reactive<{
			name: string;
			host: string;
			port: number;
			tls: boolean;
			rejectUnauthorized: boolean;
			username: string;
			password: string;
			authMethod: BouncerAuthMethod;
			clientId: string;
			syncMode: BouncerSyncMode;
		}>({
			name: "",
			host: "",
			port: 6697,
			tls: true,
			rejectUnauthorized: true,
			username: "",
			password: "",
			authMethod: "sasl",
			clientId: "thelounge",
			syncMode: "auto",
		});

		const resetForm = () => {
			editingUuid.value = "";
			errorMessage.value = "";
			form.name = "";
			form.host = "";
			form.port = 6697;
			form.tls = true;
			form.rejectUnauthorized = true;
			form.username = "";
			form.password = "";
			form.authMethod = "sasl";
			form.clientId = "thelounge";
			form.syncMode = "auto";
		};

		const openNew = () => {
			resetForm();
			showForm.value = true;
		};

		const cancelForm = () => {
			resetForm();
			showForm.value = bouncers.value.length === 0;

			if (route.query.edit || route.query.host) {
				void router.replace({name: "Bouncers"});
			}
		};

		const startEdit = (bouncer: SharedBouncer) => {
			editingUuid.value = bouncer.uuid;
			errorMessage.value = "";
			form.name = bouncer.name;
			form.host = bouncer.host;
			form.port = bouncer.port;
			form.tls = bouncer.tls;
			form.rejectUnauthorized = bouncer.rejectUnauthorized;
			form.username = bouncer.username;
			form.password = "";
			form.authMethod = bouncer.authMethod;
			form.clientId = bouncer.clientId;
			form.syncMode = bouncer.syncMode === "manual" ? "manual" : "auto";
			showForm.value = true;
		};

		const applyQuery = () => {
			const edit = typeof route.query.edit === "string" ? route.query.edit : "";

			if (edit) {
				const match = store.getters.findBouncer(edit);

				if (match) {
					startEdit(match);
				}

				return;
			}

			const host = typeof route.query.host === "string" ? route.query.host : "";

			if (host) {
				resetForm();
				form.host = host;
				form.name = typeof route.query.name === "string" ? route.query.name : host;
				const port = parseInt(String(route.query.port ?? ""), 10);

				if (Number.isInteger(port) && port > 0 && port <= 65535) {
					form.port = port;
				}

				if (route.query.tls === "0" || route.query.tls === "false") {
					form.tls = false;
				} else if (route.query.tls === "1" || route.query.tls === "true") {
					form.tls = true;
				}

				if (
					route.query.rejectUnauthorized === "0" ||
					route.query.rejectUnauthorized === "false"
				) {
					form.rejectUnauthorized = false;
				}

				if (typeof route.query.username === "string") {
					form.username = route.query.username;
				}

				if (route.query.authMethod === "pass" || route.query.authMethod === "sasl") {
					form.authMethod = route.query.authMethod;
				}

				showForm.value = true;
			}
		};

		watch(
			() => form.tls,
			(isSecure) => {
				if (isSecure && form.port === 6667) {
					form.port = 6697;
				} else if (!isSecure && form.port === 6697) {
					form.port = 6667;
				}
			}
		);

		watch(() => route.query, applyQuery, {immediate: true});

		const onBouncerList = () => {
			if (submitting.value) {
				submitting.value = false;
				resetForm();
				showForm.value = false;

				if (route.query.edit || route.query.host) {
					void router.replace({name: "Bouncers"});
				}
			} else if (bouncers.value.length === 0) {
				showForm.value = true;
			}
		};

		const onBouncerError = (data: {uuid?: string; message: string}) => {
			submitting.value = false;
			errorMessage.value = data.message;
		};

		onMounted(() => {
			socket.on("bouncer:list", onBouncerList);
			socket.on("bouncer:error", onBouncerError);
		});

		onBeforeUnmount(() => {
			socket.off("bouncer:list", onBouncerList);
			socket.off("bouncer:error", onBouncerError);
		});

		const statusLabel = (status: BouncerStatus) => {
			switch (status) {
				case "connected":
					return "Connected";
				case "connecting":
					return "Connecting…";
				case "error":
					return "Error";
				default:
					return "Disconnected";
			}
		};

		const confirmRemove = (bouncer: SharedBouncer) => {
			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove bouncer",
					text: `Are you sure you want to remove ${bouncer.name}? This will disconnect and remove all of its managed networks.`,
					button: "Remove bouncer",
				},
				(result: boolean) => {
					if (!result) {
						return;
					}

					if (editingUuid.value === bouncer.uuid) {
						cancelForm();
					}

					socket.emit("bouncer:remove", {uuid: bouncer.uuid});
				}
			);
		};

		const attachDiscovered = (bouncerUuid: string, netId: string) => {
			socket.emit("bouncer:attach-network", {bouncerUuid, netId});
		};

		const detachDiscovered = (bouncerUuid: string, netId: string) => {
			socket.emit("bouncer:detach-network", {bouncerUuid, netId});
		};

		const onSubmit = () => {
			errorMessage.value = "";
			submitting.value = true;

			const payload = {
				name: form.name,
				host: form.host,
				port: form.port,
				tls: form.tls,
				rejectUnauthorized: form.rejectUnauthorized,
				username: form.username,
				password: form.password,
				authMethod: form.authMethod,
				clientId: form.clientId || "thelounge",
				syncMode: form.syncMode,
			};

			if (editingUuid.value) {
				socket.emit("bouncer:edit", {
					uuid: editingUuid.value,
					...payload,
				});
			} else {
				socket.emit("bouncer:add", payload);
			}
		};

		return {
			config,
			bouncers,
			showForm,
			editingUuid,
			submitting,
			errorMessage,
			clientIdHelp,
			form,
			statusLabel,
			openNew,
			cancelForm,
			startEdit,
			confirmRemove,
			attachDiscovered,
			detachDiscovered,
			onSubmit,
		};
	},
});
</script>
