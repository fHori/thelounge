<template>
	<SettingCard
		title="Single sign-on"
		title-id="label-sso"
		role="group"
		aria-labelledby="label-sso"
	>
		<p v-if="status === null" class="setting-section-intro">Loading…</p>
		<template v-else>
			<p class="setting-section-intro">
				{{ status.linked ? `Linked to ${name}.` : `Not linked to ${name}.` }}
			</p>
			<div
				v-if="!status.linked && status.confirm === 'password'"
				class="setting-block password-container"
			>
				<label for="sso-password" class="sr-only">Current password</label>
				<RevealPassword v-slot:default="slotProps">
					<input
						id="sso-password"
						v-model="password"
						:type="slotProps.isVisible ? 'text' : 'password'"
						autocomplete="current-password"
						class="input"
						placeholder="Current password"
					/>
				</RevealPassword>
			</div>
			<div class="setting-action-row">
				<div class="setting-row-text">
					<div
						v-if="feedback"
						class="feedback"
						:class="feedback.ok ? 'success' : 'error'"
					>
						{{ feedback.text }}
					</div>
				</div>
				<button
					v-if="status.linked"
					type="button"
					class="btn btn-small"
					:disabled="!status.canUnlink"
					:title="status.canUnlink ? undefined : 'Add a password or passkey first'"
					@click.prevent="unlink"
				>
					Unlink
				</button>
				<button
					v-else
					type="button"
					class="btn btn-small"
					:disabled="inFlight"
					@click.prevent="link"
				>
					Link
				</button>
			</div>
		</template>
	</SettingCard>
</template>

<script lang="ts">
import {startAuthentication} from "@simplewebauthn/browser";
import {defineComponent, onBeforeUnmount, onMounted, ref} from "vue";
import socket from "../../js/socket";
import eventbus from "../../js/eventbus";
import {CONNECTION_LOST, useServerRequest} from "../../js/hooks/use-connection-lost";
import {oidcLink} from "../../js/oidcFragment";
import RevealPassword from "../RevealPassword.vue";
import SettingCard from "./SettingCard.vue";
import type {PasskeyRequestOptions} from "../../../shared/types/passkey";

type Status = {linked: boolean; confirm: "password" | "passkey" | "none"; canUnlink: boolean};
type LinkReply = {
	url?: string;
	confirm?: PasskeyRequestOptions;
	error?: string;
	retryAfter?: number;
};

export default defineComponent({
	name: "SingleSignOn",
	components: {
		RevealPassword,
		SettingCard,
	},
	props: {
		name: {type: String, required: true},
	},
	setup(props) {
		const status = ref<Status | null>(null);
		const password = ref("");
		const feedback = ref<{ok: boolean; text: string} | null>(null);
		const {inFlight, start, finish} = useServerRequest(() => {
			feedback.value = {ok: false, text: CONNECTION_LOST};
		});
		let waiting = () => false;

		const results: Record<string, string> = {
			ok: "Linked",
			expired: "That took too long. Try again.",
			denied: `Cancelled at ${props.name}`,
			group: `Your ${props.name} account isn't allowed here`,
			taken: `That ${props.name} account is linked to another user`,
			linked: "Already linked",
			unavailable: `Can't reach ${props.name}`,
		};

		// How linking went, shown once after coming back from the provider
		if (oidcLink.result) {
			feedback.value = {
				ok: oidcLink.result === "ok",
				text: results[oidcLink.result] || "Couldn't link",
			};
			oidcLink.result = null;
		}

		const fail = (text: string) => {
			feedback.value = {ok: false, text};
			finish();
		};

		const onStatus = (data: Status) => {
			status.value = data;
		};

		const onUnlinkRefused = () => {
			feedback.value = {ok: false, text: "Add a password or passkey first"};
		};

		const onLink = async (data: LinkReply) => {
			if (data.url) {
				window.location.href = data.url;
				return;
			}

			// Passwords are off: prove it's you with a passkey
			if (data.confirm) {
				const stillWaiting = waiting;
				let assertion: unknown;

				try {
					assertion = await startAuthentication({optionsJSON: data.confirm});
				} catch {
					return stillWaiting() ? fail("Cancelled") : undefined;
				}

				if (!stillWaiting()) {
					return;
				}

				socket.once("oidc:link", onLink);
				socket.emit("oidc:link", {assertion});
				return;
			}

			if (data.error === "password_incorrect") {
				return fail("That's not your current password");
			}

			if (data.error === "passkey_incorrect") {
				return fail("That passkey didn't work");
			}

			if (data.error === "throttled") {
				return fail(`Too many attempts. Try again in ${data.retryAfter}s.`);
			}

			return fail(results[data.error || ""] || "Couldn't link");
		};

		const link = () => {
			if (status.value?.confirm === "password" && !password.value) {
				feedback.value = {ok: false, text: "Enter your current password"};
				return;
			}

			waiting = start();
			feedback.value = null;
			// Left from a request whose reply was lost
			socket.off("oidc:link", onLink);
			socket.once("oidc:link", onLink);
			socket.emit("oidc:link", {password: password.value});
		};

		const unlink = () => {
			eventbus.emit(
				"confirm-dialog",
				{
					title: "Unlink single sign-on",
					text: `Unlink ${props.name}? You can no longer sign in with it.`,
					button: "Unlink",
				},
				(result: boolean) => {
					if (result) {
						feedback.value = null;
						socket.emit("oidc:unlink");
					}
				}
			);
		};

		onMounted(() => {
			socket.on("oidc:status", onStatus);
			socket.on("oidc:unlink", onUnlinkRefused);
			socket.emit("oidc:status");
		});

		onBeforeUnmount(() => {
			socket.off("oidc:status", onStatus);
			socket.off("oidc:unlink", onUnlinkRefused);
			socket.off("oidc:link", onLink);
		});

		return {status, password, inFlight, feedback, link, unlink};
	},
});
</script>
