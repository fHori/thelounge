<template>
	<SettingCard
		class="passkey-list"
		title="Passkeys"
		title-id="label-passkeys"
		role="group"
		aria-labelledby="label-passkeys"
	>
		<template v-if="!supported">
			<p class="setting-section-intro">
				This browser can't use passkeys here. They need HTTPS.
			</p>
		</template>
		<template v-else>
			<p v-if="list === null" class="setting-section-intro">Loading…</p>
			<p v-else-if="list.length === 0" class="setting-section-intro">No passkeys yet.</p>
			<div v-for="passkey in list" v-else :key="passkey.id" class="passkey-item">
				<div class="passkey-item-info">
					<strong>{{ passkey.name }}</strong>
					<span class="passkey-usage">
						Added {{ formatTime(passkey.created) }}
						<template v-if="passkey.lastUsed">
							· last used {{ formatTime(passkey.lastUsed) }}</template
						>
					</span>
				</div>
				<button
					class="btn btn-small"
					:aria-label="`Remove passkey ${passkey.name}`"
					:disabled="inFlight"
					@click.prevent="remove(passkey)"
				>
					Remove
				</button>
			</div>

			<div class="setting-block" data-setting="passkey-add">
				<label for="passkey-name" class="sr-only">Passkey name</label>
				<input
					id="passkey-name"
					v-model="name"
					class="input"
					type="text"
					maxlength="64"
					placeholder="Name (optional)"
				/>
				<div v-if="needsPassword" class="password-container">
					<label for="passkey-password" class="sr-only">Current password</label>
					<RevealPassword v-slot:default="slotProps">
						<input
							id="passkey-password"
							v-model="password"
							:type="slotProps.isVisible ? 'text' : 'password'"
							autocomplete="current-password"
							class="input"
							placeholder="Current password"
						/>
					</RevealPassword>
				</div>
			</div>
			<div class="setting-action-row">
				<div class="setting-row-text">
					<div v-if="status" class="feedback" :class="status.ok ? 'success' : 'error'">
						{{ status.text }}
					</div>
				</div>
				<button
					type="button"
					class="btn btn-small"
					:disabled="inFlight"
					@click.prevent="add"
				>
					Add passkey
				</button>
			</div>
		</template>
	</SettingCard>
</template>

<style>
.passkey-list .passkey-item {
	display: flex;
	align-items: center;
	gap: 10px;
	font-size: 14px;
	padding: 6px 0;
}

.passkey-list .passkey-item-info {
	display: flex;
	flex-direction: column;
	flex-grow: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

.passkey-list .setting-block > .password-container {
	margin-top: 8px;
}

.passkey-list .passkey-usage {
	color: var(--body-color-muted);
}
</style>

<script lang="ts">
import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
} from "@simplewebauthn/browser";
import {computed, defineComponent, onBeforeUnmount, onMounted, ref} from "vue";
import socket from "../../js/socket";
import eventbus from "../../js/eventbus";
import {CONNECTION_LOST, useServerRequest} from "../../js/hooks/use-connection-lost";
import localetime from "../../js/helpers/localetime";
import RevealPassword from "../RevealPassword.vue";
import SettingCard from "./SettingCard.vue";
import type {
	PasskeyCreationOptions,
	PasskeyInfo,
	PasskeyRequestOptions,
} from "../../../shared/types/passkey";

export default defineComponent({
	name: "Passkeys",
	components: {
		RevealPassword,
		SettingCard,
	},
	setup() {
		const supported = window.isSecureContext && browserSupportsWebAuthn();
		const list = ref<PasskeyInfo[] | null>(null);
		const confirmMode = ref<"password" | "passkey" | "none">("none");
		const needsPassword = computed(() => confirmMode.value === "password");
		const name = ref("");
		const password = ref("");
		const status = ref<{ok: boolean; text: string} | null>(null);
		const {inFlight, start, finish} = useServerRequest(() => {
			status.value = {ok: false, text: CONNECTION_LOST};
		});

		const onList = (data: {
			passkeys: PasskeyInfo[];
			confirm: "password" | "passkey" | "none";
		}) => {
			list.value = data.passkeys;
			confirmMode.value = data.confirm;
		};

		const formatTime = (time: number) => localetime(time);

		const fail = (text: string) => {
			status.value = {ok: false, text};
			finish();
		};

		// The refusals adding and removing share
		const confirmError = (data: {error?: string; retryAfter?: number}) => {
			if (data.error === "password_incorrect") {
				return "That's not your current password";
			}

			if (data.error === "passkey_incorrect") {
				return "That passkey didn't work";
			}

			if (data.error === "throttled") {
				return `Too many attempts. Try again in ${data.retryAfter}s.`;
			}

			return "Passkeys aren't available";
		};

		const add = () => {
			if (needsPassword.value && !password.value) {
				status.value = {ok: false, text: "Enter your current password"};
				return;
			}

			const waiting = start();
			status.value = null;

			const onOptions = async (data: {
				options?: PasskeyCreationOptions;
				confirm?: PasskeyRequestOptions;
				error?: string;
				retryAfter?: number;
			}) => {
				if (!waiting()) {
					return;
				}

				// Passwords are off: prove it's you with a passkey you already have
				if (data.confirm) {
					let assertion: unknown;

					try {
						assertion = await startAuthentication({optionsJSON: data.confirm});
					} catch {
						return waiting() ? fail("Cancelled") : undefined;
					}

					if (!waiting()) {
						return;
					}

					socket.once("passkey:register:options", onOptions);
					socket.emit("passkey:register:options", {assertion});
					return;
				}

				if (!data.options) {
					return fail(confirmError(data));
				}

				let response: unknown;

				try {
					response = await startRegistration({optionsJSON: data.options});
				} catch (err) {
					if (!waiting()) {
						return;
					}

					const error = err as Error;

					if (error.name === "InvalidStateError") {
						return fail("This device already has a passkey here");
					}

					return fail("Cancelled");
				}

				if (!waiting()) {
					return;
				}

				socket.once("passkey:register", (result) => {
					if (!waiting()) {
						return;
					}

					finish();

					if (result.success) {
						status.value = {ok: true, text: "Passkey added"};
						name.value = "";
						password.value = "";
					} else {
						status.value = {ok: false, text: "Couldn't add the passkey"};
					}
				});

				socket.emit("passkey:register", {response, name: name.value});
			};

			socket.once("passkey:register:options", onOptions);
			socket.emit("passkey:register:options", {password: password.value});
		};

		const remove = (passkey: PasskeyInfo) => {
			if (needsPassword.value && !password.value) {
				status.value = {ok: false, text: "Enter your current password"};
				return;
			}

			let waiting = () => false;

			const onRemoved = async (data: {
				removed?: boolean;
				confirm?: PasskeyRequestOptions;
				error?: string;
				retryAfter?: number;
			}) => {
				if (!waiting()) {
					return;
				}

				// Passwords are off: prove it's you with a passkey you already have
				if (data.confirm) {
					let assertion: unknown;

					try {
						assertion = await startAuthentication({optionsJSON: data.confirm});
					} catch {
						return waiting() ? fail("Cancelled") : undefined;
					}

					if (!waiting()) {
						return;
					}

					socket.once("passkey:remove", onRemoved);
					socket.emit("passkey:remove", {id: passkey.id, assertion});
					return;
				}

				if (data.removed) {
					finish();
					status.value = {ok: true, text: "Passkey removed"};
					password.value = "";
					return;
				}

				if (data.error === "last") {
					return fail("You need at least one passkey to sign in");
				}

				fail(confirmError(data));
			};

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Remove passkey",
					text: `Remove ${passkey.name}? You can no longer sign in with it.`,
					button: "Remove passkey",
				},
				(result: boolean) => {
					if (result) {
						waiting = start();
						status.value = null;
						socket.once("passkey:remove", onRemoved);
						socket.emit("passkey:remove", {id: passkey.id, password: password.value});
					}
				}
			);
		};

		onMounted(() => {
			socket.on("passkey:list", onList);
			socket.emit("passkey:list");
		});

		onBeforeUnmount(() => {
			socket.off("passkey:list", onList);
			socket.off("passkey:remove");
		});

		return {
			supported,
			list,
			needsPassword,
			name,
			password,
			inFlight,
			status,
			formatTime,
			add,
			remove,
		};
	},
});
</script>
