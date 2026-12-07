<template>
	<NetworkForm
		:handle-submit="handleSubmit"
		:defaults="defaults"
		:disabled="disabled"
		:via-bouncer="!!selectedBouncer"
		:via-bouncer-name="selectedBouncer?.name"
		:error-message="errorMessage"
	>
		<template v-if="!isPublic && bouncers.length > 0" v-slot:server-top>
			<div class="connect-row connect-toggle">
				<span id="label-connect-via" class="connect-row-label">Connect via</span>
				<div class="setting-choice" role="radiogroup" aria-labelledby="label-connect-via">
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
				class="connect-row connect-toggle"
			>
				<span class="connect-row-label">Status</span>
				<span class="connect-row-value">{{ statusLabel(selectedBouncer.status) }}</span>
				<router-link
					class="btn btn-small btn-go"
					:to="{name: 'BouncerEdit', params: {uuid: selectedBouncer.uuid}}"
				>
					Settings
				</router-link>
			</div>
			<template v-if="selectedBouncer && availableDiscoveredNetworks.length > 0">
				<h3>On {{ selectedBouncer.name }}</h3>
				<div
					v-for="net in availableDiscoveredNetworks"
					:key="net.netId"
					class="connect-row connect-toggle"
				>
					<span class="connect-row-label">
						{{ net.name }}
						<span v-if="net.host" class="connect-row-meta">{{ net.host }}</span>
					</span>
					<button
						type="button"
						class="btn btn-small"
						:disabled="disabled"
						@click="attachDiscovered(selectedBouncer.uuid, net.netId)"
					>
						Add
					</button>
				</div>
			</template>
			<h3 v-if="selectedBouncer">New network</h3>
		</template>
	</NetworkForm>
</template>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, ref, watch} from "vue";

import socket from "../../js/socket";
import {switchToChannel} from "../../js/router";
import {useStore} from "../../js/store";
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

		const isPublic = computed(() => Boolean(store.state.serverConfiguration?.public));
		const bouncers = computed(() => store.state.bouncers);

		const pickDefaultConnectVia = () => {
			const connected = bouncers.value.find((b) => b.status === "connected");

			if (connected) {
				return connected.uuid;
			}

			return "direct";
		};

		const connectVia = ref<string>(pickDefaultConnectVia());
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
			errorMessage.value = "";
		});

		const statusLabel = (status: string) =>
			({connecting: "Connecting", disconnected: "Disconnected", error: "Error"})[status] ??
			status;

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
			connectVia,
			selectedBouncer,
			availableDiscoveredNetworks,
			statusLabel,
			defaults,
			disabled,
			errorMessage,
			attachDiscovered,
			handleSubmit,
		};
	},
});
</script>
