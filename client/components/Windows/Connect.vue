<template>
	<NetworkForm
		:handle-submit="handleSubmit"
		:defaults="defaults"
		:disabled="disabled"
		:via-bouncer="connectVia !== 'direct'"
		:hide-form="connectVia !== 'direct' && !showCreateOnBouncer"
		:error-message="errorMessage"
	>
		<template v-if="!isPublic" v-slot:mode-switch>
			<template v-if="bouncers.length > 0">
				<div class="connect-via-section">
					<div class="connect-row connect-toggle">
						<span id="label-connect-via" class="connect-row-label">Connect via</span>
						<div
							class="setting-choice"
							role="radiogroup"
							aria-labelledby="label-connect-via"
						>
							<label>
								<input v-model="connectVia" type="radio" value="direct" />
								<span>Direct</span>
							</label>
							<label v-for="bouncer in bouncers" :key="bouncer.uuid">
								<input v-model="connectVia" type="radio" :value="bouncer.uuid" />
								<span>{{ bouncer.name }}</span>
							</label>
						</div>
					</div>
					<div
						v-if="selectedBouncer && selectedBouncer.status !== 'connected'"
						class="connect-row connect-bouncer-notice"
					>
						<p>
							Bouncer <strong>{{ selectedBouncer.name }}</strong> is currently
							{{ selectedBouncer.status }}.
						</p>
						<router-link
							class="btn btn-small"
							:to="{name: 'Bouncers', query: {edit: selectedBouncer.uuid}}"
						>
							Bouncer settings…
						</router-link>
					</div>
					<div
						v-if="selectedBouncer && selectedBouncer.status === 'connected'"
						class="connect-row connect-bouncer-discovered"
					>
						<template v-if="availableDiscoveredNetworks.length > 0">
							<div class="connect-bouncer-discovered-title">
								Available on {{ selectedBouncer.name }}
							</div>
							<div
								v-for="net in availableDiscoveredNetworks"
								:key="net.netId"
								class="connect-bouncer-discovered-item"
							>
								<div class="connect-bouncer-discovered-info">
									<span class="connect-bouncer-discovered-name">{{
										net.name
									}}</span>
									<span v-if="net.host" class="connect-bouncer-discovered-meta">
										{{ net.host
										}}<template v-if="net.port">:{{ net.port }}</template>
									</span>
									<span v-if="net.state" class="connect-bouncer-discovered-meta">
										· {{ net.state }}
									</span>
								</div>
								<button
									type="button"
									class="btn btn-small"
									:disabled="disabled"
									@click="attachDiscovered(selectedBouncer.uuid, net.netId)"
								>
									Connect
								</button>
							</div>
						</template>
						<div
							v-else-if="selectedBouncer.discoveredNetworks.length > 0"
							class="connect-bouncer-empty-row"
						>
							<span>
								All networks from {{ selectedBouncer.name }} are already connected.
							</span>
							<router-link
								class="btn btn-small"
								:to="{name: 'Bouncers', query: {edit: selectedBouncer.uuid}}"
							>
								Bouncer settings…
							</router-link>
						</div>
						<div v-else class="connect-bouncer-empty-row">
							<span> No networks configured on {{ selectedBouncer.name }} yet. </span>
						</div>
					</div>
				</div>
				<div
					v-if="selectedBouncer && selectedBouncer.status === 'connected'"
					class="connect-bouncer-create-bar"
				>
					<button
						v-if="!showCreateOnBouncer"
						type="button"
						class="btn btn-small"
						@click="showCreateOnBouncer = true"
					>
						Create a new network on {{ selectedBouncer.name }}…
					</button>
					<div v-else class="connect-bouncer-create-header">
						<h2>New network on {{ selectedBouncer.name }}</h2>
						<button
							type="button"
							class="btn btn-small"
							@click="showCreateOnBouncer = false"
						>
							Cancel
						</button>
					</div>
				</div>
			</template>
			<div v-else-if="detectedNetwork" class="connect-via-section">
				<div class="connect-row connect-bouncer-notice">
					<p>
						Bouncer auto-discovery detected on
						<strong>{{ detectedNetwork.name }}</strong>. Set it up once in Settings to
						discover and manage its networks.
					</p>
					<div class="bouncer-notice-actions">
						<button type="button" class="btn btn-small" @click="promoteDetectedBouncer">
							Set up bouncer…
						</button>
						<button
							type="button"
							class="bouncer-dismiss-btn"
							aria-label="Dismiss"
							title="Dismiss"
							@click="dismissDetectedBouncer(detectedNetwork.uuid)"
						>
							×
						</button>
					</div>
				</div>
			</div>
			<div v-else-if="!bouncerHintDismissed" class="connect-bouncer-hint">
				<span>
					Using Soju or ZNC?
					<router-link :to="{name: 'Bouncers'}">Set up a bouncer in Settings</router-link>
					to discover and manage all your networks.
				</span>
				<button
					type="button"
					class="bouncer-dismiss-btn"
					aria-label="Dismiss"
					title="Dismiss"
					@click="dismissBouncerHint"
				>
					×
				</button>
			</div>
		</template>
	</NetworkForm>
</template>

<style>
#connect .connect-via-section {
	margin: -6px 0 22px;
}

#connect .connect-via-section > .connect-row:first-child {
	border-top-width: 1px;
	border-top-left-radius: 8px;
	border-top-right-radius: 8px;
}

#connect .connect-bouncer-hint {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	margin: -8px 0 22px;
	font-size: 13px;
	color: var(--body-color-muted);
}

#connect .connect-bouncer-hint a {
	color: var(--link-color);
}

#connect .network-form .connect-bouncer-discovered {
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: 8px;
}

#connect .connect-bouncer-discovered-title {
	font-size: 12px;
	font-weight: 600;
	color: var(--body-color-muted);
}

#connect .connect-bouncer-discovered-item {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding-top: 8px;
	border-top: 1px solid var(--settings-line, rgba(255, 255, 255, 0.08));
}

#connect .connect-bouncer-discovered-item:first-of-type {
	padding-top: 2px;
	border-top: none;
}

#connect .connect-bouncer-discovered-info {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 8px;
	min-width: 0;
}

#connect .connect-bouncer-discovered-name {
	font-size: 14px;
	font-weight: 600;
	color: var(--body-color);
}

#connect .connect-bouncer-discovered-meta {
	font-size: 12px;
	color: var(--body-color-muted);
}

#connect .connect-bouncer-discovered-item .btn,
#connect .connect-bouncer-empty-row .btn,
#connect .connect-bouncer-create-bar .btn {
	width: auto;
	flex: none;
	margin: 0;
	padding: 6px 12px;
	font-size: 12px;
	white-space: nowrap;
}

#connect .connect-bouncer-empty-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	font-size: 13px;
	color: var(--body-color-muted);
}

#connect .connect-bouncer-create-bar {
	margin: -8px 0 18px;
}

#connect .connect-bouncer-create-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

#connect .connect-bouncer-create-header h2 {
	margin: 0;
}
</style>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";

import socket from "../../js/socket";
import {switchToChannel} from "../../js/router";
import {useStore} from "../../js/store";
import {
	bouncerHintDismissed,
	dismissBouncerHint,
	dismissDetectedBouncer,
	isDetectedBouncerDismissed,
} from "../../js/helpers/bouncerDismiss";
import NetworkForm, {NetworkFormDefaults} from "../NetworkForm.vue";

export default defineComponent({
	name: "Connect",
	components: {
		NetworkForm,
	},
	props: {
		queryParams: Object,
	},
	setup(props) {
		const store = useStore();
		const router = useRouter();

		const isPublic = computed(() => Boolean(store.state.serverConfiguration?.public));
		const bouncers = computed(() => store.state.bouncers);
		const detectedNetwork = computed(
			() =>
				store.state.networks.find(
					(n) =>
						n.bouncerDetected &&
						!n.bouncerManaged &&
						!isDetectedBouncerDismissed(n.uuid)
				) ?? null
		);

		const pickDefaultConnectVia = () => {
			const connected = bouncers.value.find((b) => b.status === "connected");

			if (connected) {
				return connected.uuid;
			}

			return "direct";
		};

		const connectVia = ref<string>(pickDefaultConnectVia());
		const showCreateOnBouncer = ref(false);
		const disabled = ref(false);
		const errorMessage = ref("");
		const pendingBouncerUuid = ref("");
		const pendingNetworkName = ref("");
		const pendingAttachNetId = ref("");

		const selectedBouncer = computed(
			() => bouncers.value.find((b) => b.uuid === connectVia.value) ?? null
		);
		const availableDiscoveredNetworks = computed(
			() => selectedBouncer.value?.discoveredNetworks.filter((n) => !n.added) ?? []
		);

		watch(connectVia, () => {
			showCreateOnBouncer.value = false;
			errorMessage.value = "";
		});

		watch(bouncers, (list) => {
			if (connectVia.value !== "direct" && !list.some((b) => b.uuid === connectVia.value)) {
				connectVia.value = pickDefaultConnectVia();
			}
		});

		const onBouncerError = (data: {uuid?: string; message: string}) => {
			if (!disabled.value || connectVia.value === "direct") {
				return;
			}

			disabled.value = false;
			pendingBouncerUuid.value = "";
			pendingNetworkName.value = "";
			pendingAttachNetId.value = "";
			errorMessage.value = data.message;
		};

		const onNetworkAdded = (data: {
			network: {uuid: string; name: string; bouncerUuid?: string; bouncerNetId?: string};
		}) => {
			if (
				!pendingBouncerUuid.value ||
				data.network.bouncerUuid !== pendingBouncerUuid.value
			) {
				return;
			}

			if (
				pendingAttachNetId.value &&
				data.network.bouncerNetId !== pendingAttachNetId.value
			) {
				return;
			}

			if (
				!pendingAttachNetId.value &&
				pendingNetworkName.value &&
				data.network.name !== pendingNetworkName.value
			) {
				return;
			}

			const added = store.getters.findNetwork(data.network.uuid);
			pendingBouncerUuid.value = "";
			pendingNetworkName.value = "";
			pendingAttachNetId.value = "";
			disabled.value = false;

			if (added) {
				switchToChannel(added.channels[0]);
			}
		};

		onMounted(() => {
			socket.on("bouncer:error", onBouncerError);
			socket.on("network", onNetworkAdded);
		});

		onBeforeUnmount(() => {
			socket.off("bouncer:error", onBouncerError);
			socket.off("network", onNetworkAdded);
		});

		const promoteDetectedBouncer = () => {
			const net = detectedNetwork.value;

			if (!net) {
				void router.push({name: "Bouncers"});
				return;
			}

			const handleInfo = (info: NetworkFormDefaults & {uuid: string}) => {
				if (info.uuid !== net.uuid) {
					return;
				}

				socket.off("network:info", handleInfo);
				const rawUser = info.sasl === "plain" ? info.saslAccount : info.username;
				const cleanUser = String(rawUser ?? "")
					.split("/")[0]
					.split("@")[0];

				void router.push({
					name: "Bouncers",
					query: {
						name: info.name || net.name,
						host: info.host || "",
						port: String(info.port ?? (info.tls ? 6697 : 6667)),
						tls: info.tls ? "1" : "0",
						rejectUnauthorized: info.rejectUnauthorized ? "1" : "0",
						username: cleanUser,
						authMethod: info.sasl === "plain" ? "sasl" : "pass",
					},
				});
			};

			socket.on("network:info", handleInfo);
			socket.emit("network:get", net.uuid);
		};

		const attachDiscovered = (bouncerUuid: string, netId: string) => {
			errorMessage.value = "";
			disabled.value = true;
			pendingBouncerUuid.value = bouncerUuid;
			pendingAttachNetId.value = netId;
			pendingNetworkName.value = "";
			socket.emit("bouncer:attach-network", {bouncerUuid, netId});
		};

		const handleSubmit = (data: NetworkFormDefaults) => {
			errorMessage.value = "";
			disabled.value = true;

			if (connectVia.value !== "direct") {
				pendingBouncerUuid.value = connectVia.value;
				pendingNetworkName.value = String(data.name || "").trim();
				pendingAttachNetId.value = "";

				socket.emit("bouncer:add-network", {
					bouncerUuid: connectVia.value,
					name: data.name,
					host: String(data.host || ""),
					port: data.port,
					tls: Boolean(data.tls),
					nick: data.nick,
					username: data.username,
					realname: data.realname,
					password: data.password,
				});
				return;
			}

			socket.emit("network:new", data);
		};

		const parseOverrideParams = (params?: Record<string, string>) => {
			if (!params) {
				return {};
			}

			const parsedParams: Record<string, unknown> = {};

			for (let key of Object.keys(params)) {
				let value = params[key];

				// Param can contain multiple values in an array if its supplied more than once
				if (Array.isArray(value)) {
					value = value[0];
				}

				// Support `channels` as a compatibility alias with other clients
				if (key === "channels") {
					key = "join";
				}

				if (
					!Object.prototype.hasOwnProperty.call(
						store.state.serverConfiguration?.defaults,
						key
					)
				) {
					continue;
				}

				// When the network is locked, URL overrides should not affect disabled fields
				if (
					store.state.serverConfiguration?.lockNetwork &&
					["name", "host", "port", "tls", "rejectUnauthorized"].includes(key)
				) {
					continue;
				}

				if (key === "join") {
					value = value
						.split(",")
						.map((chan) => {
							if (!chan.match(/^[#&!+]/)) {
								return `#${chan}`;
							}

							return chan;
						})
						.join(", ");
				}

				// Override server provided defaults with parameters passed in the URL if they match the data type
				switch (typeof store.state.serverConfiguration?.defaults[key]) {
					case "boolean":
						if (value === "0" || value === "false") {
							parsedParams[key] = false;
						} else {
							parsedParams[key] = !!value;
						}

						break;
					case "number":
						parsedParams[key] = Number(value);
						break;
					case "string":
						parsedParams[key] = String(value);
						break;
				}
			}

			return parsedParams;
		};

		const defaults = ref<Partial<NetworkFormDefaults>>(
			Object.assign(
				{},
				store.state.serverConfiguration?.defaults,
				parseOverrideParams(props.queryParams)
			)
		);

		return {
			isPublic,
			bouncers,
			detectedNetwork,
			connectVia,
			showCreateOnBouncer,
			selectedBouncer,
			availableDiscoveredNetworks,
			bouncerHintDismissed,
			dismissBouncerHint,
			dismissDetectedBouncer,
			defaults,
			disabled,
			errorMessage,
			attachDiscovered,
			promoteDetectedBouncer,
			handleSubmit,
		};
	},
});
</script>
