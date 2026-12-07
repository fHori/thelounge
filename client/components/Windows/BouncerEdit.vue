<template>
	<div id="connect" class="window" role="tabpanel" aria-label="Bouncer">
		<div class="header settings-header">
			<SidebarToggle />
			<SettingsCrumbs :crumbs="crumbs" />
		</div>
		<div class="settings-shell">
			<nav class="settings-nav network-menu" aria-label="Bouncer sections">
				<ul>
					<li class="settings-nav-group" aria-hidden="true">Bouncer</li>
					<li v-for="section in sections" :key="section.id">
						<button
							type="button"
							:class="[
								'network-section-' + section.icon,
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
					v-if="isNew || bouncer"
					class="settings-page-inner network-form"
					method="post"
					action=""
					@submit.prevent="onSubmit"
				>
					<h1 class="title settings-page-title">
						{{ isNew ? "Add bouncer" : `Manage ${bouncer!.name}` }}
					</h1>
					<section id="section-server">
						<h2>Server</h2>
						<div class="connect-row">
							<label for="bouncer:name">Name</label>
							<input
								id="bouncer:name"
								v-model.trim="form.name"
								class="input"
								maxlength="100"
								placeholder="Soju"
							/>
						</div>
						<template v-if="!config?.lockNetwork">
							<div class="connect-row">
								<label for="connect:host">Server</label>
								<div class="input-wrap">
									<input
										id="connect:host"
										v-model.trim="form.host"
										class="input"
										aria-label="Server address"
										maxlength="255"
										placeholder="bouncer.example.com"
										required
									/>
									<span id="connect:portseparator">:</span>
									<input
										id="connect:port"
										v-model.number="form.port"
										class="input"
										type="number"
										min="1"
										max="65535"
										aria-label="Server port"
									/>
								</div>
							</div>
							<div class="connect-row connect-toggle">
								<label for="bouncer:tls">Use secure connection (TLS)</label>
								<div class="setting-toggle">
									<input id="bouncer:tls" v-model="form.tls" type="checkbox" />
									<div class="toggle-track"><div class="toggle-thumb" /></div>
								</div>
							</div>
							<div class="connect-row connect-toggle">
								<label for="bouncer:rejectUnauthorized"
									>Only allow trusted certificates</label
								>
								<div class="setting-toggle">
									<input
										id="bouncer:rejectUnauthorized"
										v-model="form.rejectUnauthorized"
										type="checkbox"
									/>
									<div class="toggle-track"><div class="toggle-thumb" /></div>
								</div>
							</div>
						</template>
					</section>
					<section id="section-signin">
						<h2 id="label-bouncer-auth">Sign in</h2>
						<div class="connect-row">
							<label for="bouncer:username">Username</label>
							<input
								id="bouncer:username"
								v-model.trim="form.username"
								class="input"
								maxlength="100"
								required
							/>
						</div>
						<div class="connect-row">
							<label for="bouncer:password">Password</label>
							<RevealPassword
								v-slot:default="slotProps"
								class="input-wrap password-container"
							>
								<input
									id="bouncer:password"
									v-model="form.password"
									class="input"
									:type="slotProps.isVisible ? 'text' : 'password'"
									:placeholder="isNew ? '' : 'Unchanged'"
									:required="isNew"
									maxlength="300"
								/>
							</RevealPassword>
						</div>
						<div class="connect-row connect-toggle">
							<span class="connect-row-label">
								Sign in with<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="SASL works with soju and most ZNC setups. PASS sends the password as a server password."
								>
									?
								</button>
							</span>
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
						<div class="connect-row">
							<label for="bouncer:clientId">
								Client ID
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Sent as username@clientId, so the bouncer keeps this client's history position apart from your other devices."
								>
									?
								</button>
							</label>
							<input
								id="bouncer:clientId"
								v-model.trim="form.clientId"
								class="input"
								maxlength="64"
								placeholder="thelounge"
							/>
						</div>
					</section>

					<p v-if="errorMessage" class="error network-form-error" role="alert">
						{{ errorMessage }}
					</p>

					<div class="network-form-actions" :class="{'with-remove': bouncer}">
						<button
							v-if="bouncer"
							type="button"
							class="bouncer-remove"
							@click="confirmRemove"
						>
							Remove bouncer
						</button>
						<button type="submit" class="btn" :disabled="submitting">
							{{ isNew ? "Add" : "Save" }}
						</button>
					</div>
				</form>
				<div v-else class="settings-page-inner network-form">
					<h1 class="title settings-page-title">Bouncer</h1>
					<p>This bouncer is not set up here.</p>
				</div>
			</div>
		</div>
	</div>
</template>

<style>
#connect .network-section-signin::before {
	content: "\f084"; /* key */
}

#connect .network-form-actions .bouncer-remove {
	appearance: none;
	margin-right: auto;
	padding: 0;
	border: 0;
	background: transparent;
	font: inherit;
	font-size: 14px;
	color: var(--error-color, #e05252);
	cursor: pointer;
}

#connect .network-form-actions .bouncer-remove:hover {
	text-decoration: underline;
}

/* Phones: Save full width on top, Remove under it */
@media screen and (width <= 768px) {
	#connect .network-form-actions.with-remove {
		flex-direction: column-reverse;
		align-items: stretch;
		gap: 18px;
	}

	#connect .network-form-actions .bouncer-remove {
		margin: 0 auto;
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import RevealPassword from "../RevealPassword.vue";
import SidebarToggle from "../SidebarToggle.vue";
import SettingsCrumbs, {type Crumb} from "../SettingsCrumbs.vue";
import eventbus from "../../js/eventbus";
import socket from "../../js/socket";
import {useStore} from "../../js/store";
import type {BouncerAuthMethod, BouncerSyncMode} from "../../../shared/types/bouncer";

const sections = [
	{id: "server", name: "Server", icon: "connection"},
	{id: "signin", name: "Sign in", icon: "signin"},
];

export default defineComponent({
	name: "BouncerEdit",
	components: {
		RevealPassword,
		SidebarToggle,
		SettingsCrumbs,
	},
	setup() {
		const route = useRoute();
		const router = useRouter();
		const store = useStore();
		const config = computed(() => store.state.serverConfiguration);

		const isNew = computed(() => route.name === "BouncerAdd");
		const bouncer = computed(() =>
			isNew.value ? null : store.getters.findBouncer(String(route.params.uuid || ""))
		);

		const crumbs = computed<Crumb[]>(() => [
			{label: "Bouncers", to: {name: "Bouncers"}},
			{label: isNew.value ? "New bouncer" : (bouncer.value?.name ?? "Bouncer")},
		]);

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
		const submitting = ref(false);
		const errorMessage = ref("");
		const activeSection = ref("server");
		const windowEl = ref<HTMLElement | null>(null);

		const fillFromBouncer = () => {
			const b = bouncer.value;

			if (!b) {
				return;
			}

			// TLS before the port, so its port switch doesn't override the saved one
			form.tls = b.tls;
			Object.assign(form, {
				name: b.name,
				host: b.host,
				port: b.port,
				rejectUnauthorized: b.rejectUnauthorized,
				username: b.username,
				password: "",
				authMethod: b.authMethod,
				clientId: b.clientId,
				syncMode: b.syncMode === "manual" ? "manual" : "auto",
			});
		};

		// "Set up" on a network that turned out to be a bouncer fills these in
		const fillFromQuery = () => {
			const q = route.query;
			const host = typeof q.host === "string" ? q.host : "";

			if (!host) {
				return;
			}

			form.host = host;
			form.name = typeof q.name === "string" ? q.name : host;

			if (q.tls === "0" || q.tls === "false") {
				form.tls = false;
			} else if (q.tls === "1" || q.tls === "true") {
				form.tls = true;
			}

			// After TLS, so its port switch doesn't override this
			const port = parseInt(String(q.port ?? ""), 10);

			if (Number.isInteger(port) && port > 0 && port <= 65535) {
				form.port = port;
			}

			if (q.rejectUnauthorized === "0" || q.rejectUnauthorized === "false") {
				form.rejectUnauthorized = false;
			}

			if (typeof q.username === "string") {
				form.username = q.username;
			}

			if (q.authMethod === "pass" || q.authMethod === "sasl") {
				form.authMethod = q.authMethod;
			}
		};

		// Fill once per bouncer; later status updates must not wipe what you typed
		watch(
			() => (isNew.value ? "new" : (bouncer.value?.uuid ?? "")),
			() => (isNew.value ? fillFromQuery() : fillFromBouncer()),
			{immediate: true}
		);

		watch(
			() => form.tls,
			(isSecure) => {
				if (isSecure && form.port === 6667) {
					form.port = 6697;
				} else if (!isSecure && form.port === 6697) {
					form.port = 6667;
				}
			},
			{flush: "sync"}
		);

		const jumpTo = (id: string) => {
			activeSection.value = id;
			const el = document.getElementById("section-" + id);
			const root = windowEl.value;

			if (el && root) {
				root.scrollTo({top: el.offsetTop - root.offsetTop - 16, behavior: "smooth"});
			}
		};

		const backToList = () => {
			void router.push(
				bouncer.value
					? {name: "Bouncers", query: {show: bouncer.value.uuid}}
					: {name: "Bouncers"}
			);
		};

		const onBouncerList = () => {
			if (submitting.value) {
				submitting.value = false;
				backToList();
			}
		};

		const onBouncerError = (data: {uuid?: string; netId?: string; message: string}) => {
			// Errors about one of its networks belong to that network's screen
			if (data.netId || (data.uuid && bouncer.value && data.uuid !== bouncer.value.uuid)) {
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

		const confirmRemove = () => {
			const b = bouncer.value;

			if (!b) {
				return;
			}

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove bouncer",
					text: `Remove ${b.name} and the networks it added here? Nothing is deleted on the bouncer.`,
					button: "Remove bouncer",
				},
				(result: boolean) => {
					if (result) {
						socket.emit("bouncer:remove", {uuid: b.uuid});
						void router.push({name: "Bouncers"});
					}
				}
			);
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

			if (bouncer.value) {
				socket.emit("bouncer:edit", {uuid: bouncer.value.uuid, ...payload});
			} else {
				socket.emit("bouncer:add", payload);
			}
		};

		return {
			config,
			sections,
			isNew,
			bouncer,
			crumbs,
			form,
			submitting,
			errorMessage,
			activeSection,
			windowEl,
			jumpTo,
			confirmRemove,
			onSubmit,
		};
	},
});
</script>
