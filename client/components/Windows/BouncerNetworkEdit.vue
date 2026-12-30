<template>
	<div id="connect" class="window" role="tabpanel" aria-label="Edit network on bouncer">
		<div class="header settings-header">
			<SidebarToggle />
			<SettingsCrumbs :crumbs="crumbs" />
		</div>
		<div class="settings-shell">
			<nav class="settings-nav network-menu" aria-label="Network sections">
				<ul>
					<li class="settings-nav-group" aria-hidden="true">Connection</li>
					<li v-for="section in sections" :key="section.id">
						<button
							type="button"
							:class="[
								'network-section-' + section.id,
								{active: activeSection === section.id},
							]"
							:aria-current="activeSection === section.id ? 'true' : undefined"
							@click="jumpTo(section.id)"
						>
							{{ section.name }}
						</button>
					</li>
				</ul>
			</nav>
			<div ref="windowEl" class="settings-page">
				<form
					v-if="bouncer && network"
					class="settings-page-inner network-form"
					method="post"
					action=""
					@submit.prevent="onSubmit"
				>
					<h1 class="title settings-page-title">Edit {{ network.name }}</h1>
					<section id="section-connection">
						<h2>Server</h2>
						<div class="connect-row connect-toggle">
							<span class="connect-row-label">Bouncer</span>
							<span class="connect-row-value">{{ bouncer.name }}</span>
							<router-link
								class="btn btn-small btn-go"
								:to="{name: 'BouncerEdit', params: {uuid: bouncer.uuid}}"
							>
								Manage
							</router-link>
						</div>
						<div class="connect-row">
							<label for="bouncer-net:name">Name</label>
							<input
								id="bouncer-net:name"
								v-model.trim="form.name"
								class="input"
								maxlength="100"
								required
							/>
						</div>
						<div class="connect-row">
							<label for="connect:host">Server</label>
							<div class="input-wrap">
								<input
									id="connect:host"
									v-model.trim="form.host"
									class="input"
									aria-label="Server address"
									maxlength="255"
									required
								/>
								<span id="connect:portseparator">:</span>
								<input
									id="connect:port"
									v-model.trim="form.port"
									class="input"
									inputmode="numeric"
									aria-label="Server port"
									:placeholder="form.tls ? '6697' : '6667'"
								/>
							</div>
						</div>
						<div class="connect-row">
							<label for="bouncer-net:password">Password</label>
							<RevealPassword
								v-slot:default="slotProps"
								class="input-wrap password-container"
							>
								<input
									id="bouncer-net:password"
									v-model="form.password"
									class="input"
									:type="slotProps.isVisible ? 'text' : 'password'"
									placeholder="Unchanged"
									maxlength="300"
								/>
							</RevealPassword>
						</div>
						<div class="connect-row connect-toggle">
							<label for="bouncer-net:tls">Use secure connection (TLS)</label>
							<div class="setting-toggle">
								<input id="bouncer-net:tls" v-model="form.tls" type="checkbox" />
								<div class="toggle-track"><div class="toggle-thumb" /></div>
							</div>
						</div>
					</section>
					<section id="section-identity">
						<h2>Identity</h2>
						<div class="connect-row">
							<label for="bouncer-net:nick">Nick</label>
							<input
								id="bouncer-net:nick"
								v-model.trim="form.nick"
								class="input"
								maxlength="100"
								placeholder="Default"
							/>
						</div>
						<div class="connect-row">
							<label for="bouncer-net:username">Username</label>
							<input
								id="bouncer-net:username"
								v-model.trim="form.username"
								class="input"
								maxlength="100"
								placeholder="Default"
							/>
						</div>
						<div class="connect-row">
							<label for="bouncer-net:realname">Real name</label>
							<input
								id="bouncer-net:realname"
								v-model.trim="form.realname"
								class="input"
								maxlength="300"
								placeholder="Default"
							/>
						</div>
					</section>

					<p v-if="errorMessage" class="error network-form-error" role="alert">
						{{ errorMessage }}
					</p>

					<div class="network-form-actions">
						<button type="submit" class="btn" :disabled="submitting">Save</button>
					</div>
				</form>
				<div v-else class="settings-page-inner network-form">
					<h1 class="title settings-page-title">Edit network</h1>
					<p>
						{{
							bouncer
								? `${bouncer.name} is offline or no longer lists this network.`
								: "This bouncer is not set up here."
						}}
					</p>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import RevealPassword from "../RevealPassword.vue";
import SidebarToggle from "../SidebarToggle.vue";
import SettingsCrumbs, {type Crumb} from "../SettingsCrumbs.vue";
import socket from "../../js/socket";
import {CONNECTION_LOST, useServerRequest} from "../../js/hooks/use-connection-lost";
import {useStore} from "../../js/store";
import {switchToChannel} from "../../js/router";
import type {
	BouncerChangeNetworkData,
	BouncerDiscoveredNetwork,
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

const sections = [
	{id: "connection", name: "Server"},
	{id: "identity", name: "Identity"},
];

function fieldsFrom(network: BouncerDiscoveredNetwork): Fields {
	return {
		name: network.name,
		host: network.host ?? "",
		port: network.port ? String(network.port) : "",
		tls: network.tls ?? true,
		nick: network.nick ?? "",
		username: network.username ?? "",
		realname: network.realname ?? "",
	};
}

export default defineComponent({
	name: "BouncerNetworkEdit",
	components: {
		RevealPassword,
		SidebarToggle,
		SettingsCrumbs,
	},
	setup() {
		const route = useRoute();
		const router = useRouter();
		const store = useStore();

		const bouncerUuid = computed(() => String(route.params.bouncer || ""));
		const netId = computed(() => String(route.params.netId || ""));
		const bouncer = computed(() => store.getters.findBouncer(bouncerUuid.value));
		const network = computed(() =>
			bouncer.value?.status === "connected"
				? (bouncer.value.discoveredNetworks.find((n) => n.netId === netId.value) ?? null)
				: null
		);

		let initial: Fields | null = null;
		const form = reactive({
			name: "",
			host: "",
			port: "",
			tls: true,
			nick: "",
			username: "",
			realname: "",
			password: "",
		});
		const crumbs = computed<Crumb[]>(() => [
			{label: "Bouncers", to: {name: "Bouncers"}},
			...(bouncer.value
				? [
						{
							label: bouncer.value.name,
							to: {name: "Bouncers", query: {show: bouncer.value.uuid}},
						},
					]
				: []),
			{label: network.value?.name ?? "Network"},
		]);
		const errorMessage = ref("");
		const {
			inFlight: submitting,
			start: startSubmit,
			finish: finishSubmit,
		} = useServerRequest(() => {
			errorMessage.value = CONNECTION_LOST;
		});
		const activeSection = ref("connection");
		const windowEl = ref<HTMLElement | null>(null);

		const fill = () => {
			if (!network.value) {
				initial = null;
				return;
			}

			initial = fieldsFrom(network.value);
			Object.assign(form, initial, {password: ""});
			errorMessage.value = "";
		};

		// Fill once per network; later list updates must not wipe what you typed
		watch(() => (network.value ? `${bouncerUuid.value}/${netId.value}` : ""), fill, {
			immediate: true,
		});

		const jumpTo = (id: string) => {
			activeSection.value = id;
			const el = document.getElementById("section-" + id);
			const root = windowEl.value;

			if (el && root) {
				root.scrollTo({
					top: el.offsetTop - root.offsetTop - 16,
					behavior: "smooth",
				});
			}
		};

		const isThis = (data: {uuid?: string; netId?: string}) =>
			data.uuid === bouncerUuid.value && data.netId === netId.value;

		const leave = () => {
			// Back to the network's chat if it's added here, else to the bouncer
			const added = store.state.networks.find(
				(n) => n.bouncerUuid === bouncerUuid.value && n.bouncerNetId === netId.value
			);

			if (added) {
				switchToChannel(added.channels[0]);
			} else {
				void router.push({name: "Bouncers"});
			}
		};

		const onChanged = (data: {uuid: string; netId: string}) => {
			if (isThis(data) && submitting.value) {
				finishSubmit();
				leave();
			}
		};

		const onError = (data: {uuid?: string; netId?: string; message: string}) => {
			if (isThis(data)) {
				finishSubmit();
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

			if (!initial) {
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
				bouncerUuid: bouncerUuid.value,
				netId: netId.value,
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
				leave();
				return;
			}

			startSubmit();
			socket.emit("bouncer:change-network", changes);
		};

		return {
			crumbs,
			sections,
			bouncer,
			network,
			form,
			submitting,
			errorMessage,
			activeSection,
			windowEl,
			jumpTo,
			onSubmit,
		};
	},
});
</script>
