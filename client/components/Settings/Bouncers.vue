<template>
	<div id="bouncer-settings" @change.stop>
		<h1 class="settings-page-title">Bouncers</h1>
		<p class="settings-page-intro">Add a Soju or ZNC bouncer to sync its networks.</p>

		<template v-for="bouncer in bouncers" :key="bouncer.uuid">
			<section v-if="editingUuid !== bouncer.uuid" class="setting-section">
				<h2 class="setting-section-title bouncer-title">
					<span>{{ bouncer.name }}</span>
					<span :class="['bouncer-status', `status-${bouncer.status}`]">
						{{ statusLabel(bouncer.status) }}
					</span>
					<button type="button" class="btn btn-small" @click="startEdit(bouncer)">
						Edit
					</button>
				</h2>
				<div class="setting-section-body">
					<div v-if="bouncer.error" class="setting-row bouncer-error">
						{{ bouncer.error }}
					</div>
					<div class="setting-row">
						<div class="setting-row-text">
							<label :for="`bouncer-auto-${bouncer.uuid}`" class="setting-row-label"
								>Add new networks automatically</label
							>
						</div>
						<div class="setting-toggle">
							<input
								:id="`bouncer-auto-${bouncer.uuid}`"
								:checked="bouncer.syncMode !== 'manual'"
								type="checkbox"
								@change="setAutoAdd(bouncer, $event)"
							/>
							<div class="toggle-track"><div class="toggle-thumb" /></div>
						</div>
					</div>
				</div>
				<div class="bouncer-subtitle" role="heading" aria-level="3">Networks</div>
				<div class="setting-section-body">
					<template v-for="net in bouncer.discoveredNetworks" :key="net.netId">
						<BouncerNetworkForm
							v-if="editingNet === netKey(bouncer, net.netId)"
							:bouncer="bouncer"
							:network="net"
							@close="closeNetForm"
						/>
						<div v-else class="setting-row">
							<div class="setting-row-text">
								<label
									:for="`bouncer-net-${bouncer.uuid}-${net.netId}`"
									class="setting-row-label"
									>{{ net.name }}</label
								>
								<div
									v-if="
										net.host &&
										net.host.toLowerCase() !== net.name.toLowerCase()
									"
									class="setting-row-description"
								>
									{{ net.host }}
								</div>
							</div>
							<button
								v-if="bouncer.status === 'connected'"
								type="button"
								class="btn btn-small bouncer-net-edit"
								:aria-label="`Edit ${net.name}`"
								@click="editingNet = netKey(bouncer, net.netId)"
							>
								Edit
							</button>
							<div class="setting-toggle">
								<input
									:id="`bouncer-net-${bouncer.uuid}-${net.netId}`"
									:checked="net.added"
									type="checkbox"
									@change="setNetworkAdded(bouncer, net.netId, $event)"
								/>
								<div class="toggle-track"><div class="toggle-thumb" /></div>
							</div>
						</div>
					</template>
					<div
						v-if="bouncer.discoveredNetworks.length === 0"
						class="setting-section-intro"
					>
						No networks yet
					</div>
				</div>
			</section>
			<template v-else>
				<!-- the edit form takes this bouncer's place -->
				<section class="setting-section">
					<h2 class="setting-section-title">Edit {{ bouncer.name }}</h2>
					<div class="setting-section-body">
						<div class="setting-row">
							<div class="setting-row-text">
								<label for="bouncer-name" class="setting-row-label">Name</label>
							</div>
							<input
								id="bouncer-name"
								v-model.trim="form.name"
								type="text"
								class="input"
								maxlength="100"
								placeholder="Soju"
							/>
						</div>
						<template v-if="!config?.lockNetwork">
							<div class="setting-row">
								<div class="setting-row-text">
									<label for="bouncer-host" class="setting-row-label"
										>Server</label
									>
								</div>
								<div class="bouncer-server">
									<input
										id="bouncer-host"
										v-model.trim="form.host"
										type="text"
										class="input"
										maxlength="255"
										placeholder="bouncer.example.com"
									/>
									<input
										id="bouncer-port"
										v-model.number="form.port"
										type="number"
										min="1"
										max="65535"
										class="input bouncer-port"
										aria-label="Port"
									/>
								</div>
							</div>
							<div class="setting-row">
								<div class="setting-row-text">
									<label for="bouncer-tls" class="setting-row-label"
										>Use TLS</label
									>
								</div>
								<div class="setting-toggle">
									<input id="bouncer-tls" v-model="form.tls" type="checkbox" />
									<div class="toggle-track"><div class="toggle-thumb" /></div>
								</div>
							</div>
						</template>
						<div class="setting-row">
							<div class="setting-row-text">
								<label for="bouncer-username" class="setting-row-label"
									>Username</label
								>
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
								<label for="bouncer-password" class="setting-row-label"
									>Password</label
								>
							</div>
							<RevealPassword v-slot:default="slotProps" class="password-container">
								<input
									id="bouncer-password"
									v-model="form.password"
									:type="slotProps.isVisible ? 'text' : 'password'"
									class="input"
									:placeholder="editingUuid ? 'Unchanged' : ''"
									maxlength="300"
								/>
							</RevealPassword>
						</div>
						<template v-if="showMore">
							<div v-if="!config?.lockNetwork" class="setting-row">
								<div class="setting-row-text">
									<label
										for="bouncer-reject-unauthorized"
										class="setting-row-label"
										>Only allow trusted certificates</label
									>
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
									<span id="label-bouncer-auth" class="setting-row-label"
										>Sign in with</span
									>
								</div>
								<div
									class="setting-choice"
									role="radiogroup"
									aria-labelledby="label-bouncer-auth"
								>
									<label>
										<input
											v-model="form.authMethod"
											type="radio"
											value="sasl"
										/>
										<span>SASL</span>
									</label>
									<label>
										<input
											v-model="form.authMethod"
											type="radio"
											value="pass"
										/>
										<span>PASS</span>
									</label>
								</div>
							</div>
							<div class="setting-row">
								<div class="setting-row-text">
									<label for="bouncer-client-id" class="setting-row-label"
										>Client ID</label
									><SettingHelp
										text="Sent as username@clientId, so the bouncer keeps this client's history position apart from your other devices."
										:open="clientIdHelp"
										@toggle="clientIdHelp = !clientIdHelp"
									/>
									<div v-if="clientIdHelp" class="setting-row-description">
										Sent as username@clientId, so the bouncer keeps this
										client's history position apart from your other devices.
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
						</template>
						<div class="setting-action-row bouncer-form-actions">
							<button
								v-if="editingUuid"
								type="button"
								class="bouncer-remove"
								@click="confirmRemove(bouncer)"
							>
								Remove bouncer
							</button>
							<button
								v-if="!showMore"
								type="button"
								class="bouncer-more"
								@click="showMore = true"
							>
								More options
							</button>
							<span class="bouncer-spacer" />
							<div v-if="errorMessage" class="feedback error">{{ errorMessage }}</div>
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
								{{ editingUuid ? "Save" : "Add" }}
							</button>
						</div>
					</div>
				</section>
			</template>
		</template>

		<section v-if="showForm && !editingUuid" class="setting-section">
			<h2 class="setting-section-title">Add bouncer</h2>
			<div class="setting-section-body">
				<div class="setting-row">
					<div class="setting-row-text">
						<label for="bouncer-name" class="setting-row-label">Name</label>
					</div>
					<input
						id="bouncer-name"
						v-model.trim="form.name"
						type="text"
						class="input"
						maxlength="100"
						placeholder="Soju"
					/>
				</div>
				<template v-if="!config?.lockNetwork">
					<div class="setting-row">
						<div class="setting-row-text">
							<label for="bouncer-host" class="setting-row-label">Server</label>
						</div>
						<div class="bouncer-server">
							<input
								id="bouncer-host"
								v-model.trim="form.host"
								type="text"
								class="input"
								maxlength="255"
								placeholder="bouncer.example.com"
							/>
							<input
								id="bouncer-port"
								v-model.number="form.port"
								type="number"
								min="1"
								max="65535"
								class="input bouncer-port"
								aria-label="Port"
							/>
						</div>
					</div>
					<div class="setting-row">
						<div class="setting-row-text">
							<label for="bouncer-tls" class="setting-row-label">Use TLS</label>
						</div>
						<div class="setting-toggle">
							<input id="bouncer-tls" v-model="form.tls" type="checkbox" />
							<div class="toggle-track"><div class="toggle-thumb" /></div>
						</div>
					</div>
				</template>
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
							:placeholder="editingUuid ? 'Unchanged' : ''"
							maxlength="300"
						/>
					</RevealPassword>
				</div>
				<template v-if="showMore">
					<div v-if="!config?.lockNetwork" class="setting-row">
						<div class="setting-row-text">
							<label for="bouncer-reject-unauthorized" class="setting-row-label"
								>Only allow trusted certificates</label
							>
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
							<span id="label-bouncer-auth" class="setting-row-label"
								>Sign in with</span
							>
						</div>
						<div
							class="setting-choice"
							role="radiogroup"
							aria-labelledby="label-bouncer-auth"
						>
							<label>
								<input v-model="form.authMethod" type="radio" value="sasl" />
								<span>SASL</span>
							</label>
							<label>
								<input v-model="form.authMethod" type="radio" value="pass" />
								<span>PASS</span>
							</label>
						</div>
					</div>
					<div class="setting-row">
						<div class="setting-row-text">
							<label for="bouncer-client-id" class="setting-row-label"
								>Client ID</label
							><SettingHelp
								text="Sent as username@clientId, so the bouncer keeps this client's history position apart from your other devices."
								:open="clientIdHelp"
								@toggle="clientIdHelp = !clientIdHelp"
							/>
							<div v-if="clientIdHelp" class="setting-row-description">
								Sent as username@clientId, so the bouncer keeps this client's
								history position apart from your other devices.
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
				</template>
				<div class="setting-action-row bouncer-form-actions">
					<button
						v-if="editingUuid"
						type="button"
						class="bouncer-remove"
						@click="confirmRemove(editingBouncer)"
					>
						Remove bouncer
					</button>
					<button
						v-if="!showMore"
						type="button"
						class="bouncer-more"
						@click="showMore = true"
					>
						More options
					</button>
					<span class="bouncer-spacer" />
					<div v-if="errorMessage" class="feedback error">{{ errorMessage }}</div>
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
						{{ editingUuid ? "Save" : "Add" }}
					</button>
				</div>
			</div>
		</section>

		<button v-if="!showForm" type="button" class="btn btn-small" @click="openNew">
			Add bouncer
		</button>
	</div>
</template>

<style>
#bouncer-settings .bouncer-title {
	display: flex;
	align-items: center;
	gap: 10px;
}

#bouncer-settings .bouncer-title .btn {
	margin: 0 0 0 auto;
}

#bouncer-settings .bouncer-status {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	font-weight: 500;
	color: var(--body-color-muted);
}

#bouncer-settings .bouncer-status::before {
	content: "";
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: currentcolor;
}

#bouncer-settings .bouncer-status.status-connected::before {
	background: #46a046;
}

#bouncer-settings .bouncer-status.status-error {
	color: var(--error-color, #e05252);
}

#bouncer-settings .bouncer-subtitle {
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--body-color-muted);
	margin: 20px 0 8px;
}

#bouncer-settings .bouncer-error {
	font-size: 13px;
	color: var(--error-color, #e05252);
}

#bouncer-settings .bouncer-server {
	display: flex;
	align-items: center;
	gap: 6px;
}

#bouncer-settings .bouncer-server .bouncer-port {
	width: 90px;
}

#bouncer-settings .bouncer-more {
	appearance: none;
	border: 0;
	background: transparent;
	padding: 0;
	font: inherit;
	font-size: 13px;
	color: var(--link-color);
	cursor: pointer;
}

#bouncer-settings .bouncer-form-actions {
	display: flex;
	align-items: center;
	gap: 8px;
}

#bouncer-settings .bouncer-form-actions .bouncer-spacer {
	flex: 1;
}

#bouncer-settings .bouncer-form-actions .feedback {
	margin: 0;
}

#bouncer-settings .bouncer-form-actions .btn {
	margin: 0;
}

#bouncer-settings .bouncer-net-edit {
	margin: 0 -12px 0 0;
}

#bouncer-settings .bouncer-remove {
	appearance: none;
	border: 0;
	background: transparent;
	padding: 0;
	font: inherit;
	font-size: 13px;
	color: var(--error-color, #e05252);
	cursor: pointer;
}
</style>

<script lang="ts">
import {
	computed,
	defineComponent,
	nextTick,
	onBeforeUnmount,
	onMounted,
	reactive,
	ref,
	watch,
} from "vue";
import {useRoute, useRouter} from "vue-router";
import SettingHelp from "./SettingHelp.vue";
import BouncerNetworkForm from "./BouncerNetworkForm.vue";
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
		SettingHelp,
		RevealPassword,
		BouncerNetworkForm,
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
		const showMore = ref(false);
		// "<bouncer uuid>/<netid>" of the network whose form is open
		const editingNet = ref("");
		const netKey = (bouncer: SharedBouncer, netId: string) => `${bouncer.uuid}/${netId}`;
		const editingBouncer = computed(
			() => bouncers.value.find((b) => b.uuid === editingUuid.value) ?? null
		);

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
			showMore.value = false;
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

		const closeNetForm = () => {
			editingNet.value = "";

			if (route.query.network) {
				void router.replace({name: "Bouncers"});
			}
		};

		const applyQuery = () => {
			// From a network's right-click menu: open its form on the bouncer
			const network = typeof route.query.network === "string" ? route.query.network : "";
			const bouncerUuid = typeof route.query.bouncer === "string" ? route.query.bouncer : "";

			if (network && bouncerUuid) {
				const match = store.getters.findBouncer(bouncerUuid);

				if (match?.discoveredNetworks.some((n) => n.netId === network)) {
					editingNet.value = netKey(match, network);
					void nextTick(() =>
						document
							.querySelector("#bouncer-settings .bouncer-network-form")
							?.scrollIntoView({block: "center"})
					);
				}

				return;
			}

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

		const onBouncerError = (data: {uuid?: string; netId?: string; message: string}) => {
			// A network's own form shows its errors
			if (data.netId) {
				return;
			}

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
					return "Connecting";
				case "error":
					return "Error";
				default:
					return "Disconnected";
			}
		};

		const confirmRemove = (bouncer: SharedBouncer | null) => {
			if (!bouncer) {
				return;
			}

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove bouncer",
					text: `Remove ${bouncer.name} and the networks it added here? Nothing is deleted on the bouncer.`,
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

		const setNetworkAdded = (bouncer: SharedBouncer, netId: string, event: Event) => {
			const input = event.target as HTMLInputElement;
			const emit = () =>
				socket.emit(input.checked ? "bouncer:attach-network" : "bouncer:detach-network", {
					bouncerUuid: bouncer.uuid,
					netId,
				});
			const network = store.state.networks.find(
				(n) => n.bouncerUuid === bouncer.uuid && n.bouncerNetId === netId
			);

			// Switching off a network you're connected to closes it here
			if (input.checked || !network?.status.connected) {
				emit();
				return;
			}

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove network",
					text: `You're connected to ${network.name}. Remove it here? Nothing is deleted on the bouncer.`,
					button: "Remove network",
				},
				(result: boolean) => {
					if (result) {
						emit();
					} else {
						input.checked = true;
					}
				}
			);
		};

		const setAutoAdd = (bouncer: SharedBouncer, event: Event) => {
			const auto = (event.target as HTMLInputElement).checked;
			socket.emit("bouncer:edit", {uuid: bouncer.uuid, syncMode: auto ? "auto" : "manual"});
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
			showMore,
			editingNet,
			netKey,
			closeNetForm,
			editingBouncer,
			form,
			statusLabel,
			openNew,
			cancelForm,
			startEdit,
			confirmRemove,
			setNetworkAdded,
			setAutoAdd,
			onSubmit,
		};
	},
});
</script>
