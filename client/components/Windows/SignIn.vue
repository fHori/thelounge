<template>
	<div id="sign-in" class="window" role="tabpanel" aria-label="Sign-in">
		<form class="container" method="post" action="" @submit="onSubmit">
			<ThemedLogo layout="vertical" class="sign-in-logo" />
			<ThemedLogo layout="vertical" inverted class="sign-in-logo" />

			<label for="signin-username">Username</label>
			<input
				id="signin-username"
				v-model.trim="username"
				class="input"
				type="text"
				name="username"
				autocapitalize="none"
				autocorrect="off"
				autocomplete="username"
				required
				autofocus
			/>

			<div class="password-container">
				<label for="signin-password">Password</label>
				<RevealPassword v-slot:default="slotProps">
					<input
						id="signin-password"
						v-model="password"
						:type="slotProps.isVisible ? 'text' : 'password'"
						class="input"
						autocapitalize="none"
						autocorrect="off"
						autocomplete="current-password"
						required
					/>
				</RevealPassword>
			</div>

			<div v-if="errorShown" class="error">
				<template v-if="retryAfter"
					>Too many attempts. Try again in {{ retryAfter }}s.</template
				>
				<template v-else-if="passkeyError">{{ passkeyError }}</template>
				<template v-else>Authentication failed.</template>
			</div>

			<button :disabled="inFlight" type="submit" class="btn">Sign in</button>

			<button
				v-if="passkeysShown"
				:disabled="inFlight"
				type="button"
				class="btn sign-in-passkey"
				@click="onPasskey"
			>
				Sign in with passkey
			</button>
		</form>
	</div>
</template>

<script lang="ts">
import storage from "../../js/localStorage";
import socket from "../../js/socket";
import RevealPassword from "../RevealPassword.vue";
import ThemedLogo from "../ThemedLogo.vue";
import {browserSupportsWebAuthn, startAuthentication} from "@simplewebauthn/browser";
import {computed, defineComponent, onBeforeUnmount, onMounted, ref} from "vue";
import {useStore} from "../../js/store";

export default defineComponent({
	name: "SignIn",
	components: {
		ThemedLogo,
		RevealPassword,
	},
	setup() {
		const store = useStore();
		const inFlight = ref(false);
		const passkeyError = ref("");
		const passkeysShown = computed(
			() =>
				!!store.state.signInOptions?.passkeys &&
				window.isSecureContext &&
				browserSupportsWebAuthn()
		);
		const errorShown = ref(false);
		const retryAfter = ref(0);

		const username = ref(storage.get("user") || "");
		const password = ref("");

		const onAuthFailed = (data?: {retryAfter: number}) => {
			inFlight.value = false;
			errorShown.value = true;
			retryAfter.value = data?.retryAfter ?? 0;
		};

		const passkeyFailed = (message: string) => {
			inFlight.value = false;
			errorShown.value = true;
			retryAfter.value = 0;
			passkeyError.value = message;
		};

		const onPasskey = () => {
			inFlight.value = true;
			errorShown.value = false;
			passkeyError.value = "";

			socket.once("auth:passkey:options", async (data) => {
				if (!data.options) {
					return passkeyFailed("Passkeys aren't available.");
				}

				let response: unknown;

				try {
					response = await startAuthentication({optionsJSON: data.options});
				} catch {
					return passkeyFailed("Passkey sign-in cancelled.");
				}

				socket.emit("auth:perform", {
					passkey: response,
					visible: document.visibilityState === "visible",
				});
			});

			socket.emit("auth:passkey:options");
		};

		const onSubmit = (event: Event) => {
			event.preventDefault();

			if (!username.value || !password.value) {
				return;
			}

			inFlight.value = true;
			errorShown.value = false;
			passkeyError.value = "";

			const values = {
				user: username.value,
				password: password.value,
			};

			storage.set("user", values.user);

			socket.emit("auth:perform", values);
		};

		onMounted(() => {
			socket.on("auth:failed", onAuthFailed);
		});

		onBeforeUnmount(() => {
			socket.off("auth:failed", onAuthFailed);
		});

		return {
			inFlight,
			errorShown,
			retryAfter,
			passkeyError,
			passkeysShown,
			onPasskey,
			username,
			password,
			onSubmit,
		};
	},
});
</script>
