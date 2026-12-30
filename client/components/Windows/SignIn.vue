<template>
	<div id="sign-in" class="window" role="tabpanel" aria-label="Sign-in">
		<form class="container" method="post" action="" @submit="onSubmit">
			<ThemedLogo layout="vertical" class="sign-in-logo" />
			<ThemedLogo layout="vertical" inverted class="sign-in-logo" />

			<template v-if="step">
				<h2 class="sign-in-step-title">
					{{ step === "verify" ? "Confirm with your passkey" : "Add a passkey" }}
				</h2>
				<p class="sign-in-step-text">
					<template v-if="step === 'verify'"
						>This server asks for a passkey too.</template
					>
					<template v-else>This server needs a passkey. Add one to continue.</template>
				</p>

				<div v-if="message" class="error">{{ message }}</div>

				<div class="sign-in-actions">
					<button
						:disabled="inFlight"
						type="button"
						class="btn sign-in-primary sign-in-key"
						@click="onStep"
					>
						{{ step === "verify" ? "Use passkey" : "Add passkey" }}
					</button>
					<button type="button" class="sign-in-cancel" @click="cancelStep">Cancel</button>
				</div>
			</template>

			<template v-else>
				<template v-if="passwordShown">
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
				</template>

				<div v-if="message" class="error">{{ message }}</div>

				<div class="sign-in-actions">
					<button
						v-if="passwordShown"
						:disabled="inFlight"
						type="submit"
						class="btn sign-in-primary"
					>
						Sign in
					</button>

					<div
						v-if="passwordShown && (passkeysShown || oidcName)"
						class="sign-in-divider"
					>
						<span>or</span>
					</div>

					<button
						v-if="passkeysShown"
						:disabled="inFlight"
						type="button"
						class="btn sign-in-alt sign-in-key sign-in-passkey"
						:class="{'sign-in-primary': !passwordShown}"
						@click="onPasskey"
					>
						Sign in with passkey
					</button>

					<a
						v-if="oidcName"
						href="auth/oidc/start"
						class="btn sign-in-alt sign-in-oidc"
						:class="{'sign-in-primary': !passwordShown && !passkeysShown}"
						>Sign in with {{ oidcName }}</a
					>

					<p
						v-if="!passwordShown && !passkeysShown && !oidcName"
						class="sign-in-step-text"
					>
						Passkeys need HTTPS and a browser that supports them.
					</p>
				</div>
			</template>
		</form>
	</div>
</template>

<style>
#sign-in .sign-in-actions {
	display: flex;
	flex-direction: column;
	gap: 12px;
	width: 100%;
	margin-top: 24px;
}

#sign-in .sign-in-actions .btn {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	margin: 0;
	padding: 10px 16px;
	font-size: 14px;
	font-weight: 600;
	letter-spacing: 0;
	word-spacing: 0;
	text-transform: none;
}

#sign-in .btn.sign-in-primary {
	background: var(--button-color);
	border-color: var(--button-color);
	color: var(--button-text-color-hover);
}

#sign-in .btn.sign-in-primary:hover:not(:disabled) {
	opacity: 0.9;
}

#sign-in .btn.sign-in-alt:not(.sign-in-primary) {
	border: 1px solid var(--input-border-color);
	background: transparent;
	color: var(--body-color);
}

#sign-in .btn.sign-in-alt:not(.sign-in-primary):hover,
#sign-in .btn.sign-in-alt:not(.sign-in-primary):focus {
	border-color: var(--button-color);
	background: transparent;
	color: var(--body-color);
}

#sign-in .sign-in-key::before {
	content: "\f084";
	font: normal normal 900 14px/1 "Font Awesome 7 Pro";
	margin-right: 8px;
	color: inherit;
}

#sign-in a.btn {
	text-decoration: none;
}

#sign-in .sign-in-oidc::before {
	content: "\f2f6";
	font: normal normal 900 14px/1 "Font Awesome 7 Pro";
	margin-right: 8px;
	color: inherit;
}

#sign-in .btn.sign-in-alt:not(.sign-in-primary)::before {
	color: var(--button-color);
}

#sign-in .sign-in-divider {
	display: flex;
	align-items: center;
	gap: 12px;
	color: var(--body-color-muted);
	font-size: 12px;
	letter-spacing: 1px;
	text-transform: uppercase;
}

#sign-in .sign-in-divider::before,
#sign-in .sign-in-divider::after {
	content: "";
	flex: 1;
	border-top: 1px solid var(--input-border-color);
}

#sign-in .sign-in-step-title {
	border: 0;
	color: var(--body-color);
	font-size: 18px;
	font-weight: 600;
	margin: 24px 0 6px;
	padding: 0;
}

#sign-in .sign-in-step-text {
	color: var(--body-color-muted);
	margin: 0;
	text-align: center;
}

#sign-in .sign-in-cancel {
	align-self: center;
	background: none;
	border: 0;
	color: var(--body-color-muted);
	cursor: pointer;
	font: inherit;
	font-size: 14px;
	padding: 4px;
}

#sign-in .sign-in-cancel:hover,
#sign-in .sign-in-cancel:focus {
	color: var(--body-color);
	text-decoration: underline;
}
</style>

<script lang="ts">
import storage from "../../js/localStorage";
import socket from "../../js/socket";
import RevealPassword from "../RevealPassword.vue";
import ThemedLogo from "../ThemedLogo.vue";
import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
} from "@simplewebauthn/browser";
import {computed, defineComponent, onBeforeUnmount, onMounted, ref} from "vue";
import {useStore} from "../../js/store";
import {
	CONNECTION_LOST,
	useConnectionLost,
	useServerRequest,
} from "../../js/hooks/use-connection-lost";
import {oidcCode, oidcError} from "../../js/oidcFragment";
import type {PasskeyCreationOptions, PasskeyRequestOptions} from "../../../shared/types/passkey";

const oidcMessages: Record<string, string> = {
	username: "Your account has no usable username.",
	group: "Your account isn't allowed here.",
	unknown: "No account here matches your sign-in.",
	expired: "Sign-in took too long. Try again.",
	denied: "Sign-in was cancelled.",
};

export default defineComponent({
	name: "SignIn",
	components: {
		ThemedLogo,
		RevealPassword,
	},
	setup() {
		const store = useStore();
		// Back from the provider with an error, or with a code the server refused
		const message = ref(
			oidcError
				? oidcMessages[oidcError] || "Single sign-on failed."
				: oidcCode
					? "Single sign-on failed."
					: ""
		);
		const oidcName = computed(() => store.state.signInOptions?.oidc?.name);

		const passwordShown = computed(() => store.state.signInOptions?.password !== false);
		const passkeysShown = computed(
			() =>
				!!store.state.signInOptions?.passkeys &&
				window.isSecureContext &&
				browserSupportsWebAuthn()
		);

		// The passkey the server asks for after a correct password
		const step = ref<"verify" | "enroll" | null>(null);
		let stepOptions: PasskeyRequestOptions | PasskeyCreationOptions | null = null;

		const {inFlight, start, finish} = useServerRequest(() => {
			message.value = CONNECTION_LOST;
		});

		// The server only takes the answer over the connection it asked on
		useConnectionLost(() => {
			if (step.value) {
				step.value = null;
				stepOptions = null;
				message.value = CONNECTION_LOST;
			}
		});

		const username = ref(storage.get("user") || "");
		const password = ref("");

		const fail = (text: string) => {
			finish();
			message.value = text;
		};

		const onAuthFailed = (data?: {retryAfter: number}) => {
			step.value = null;
			fail(
				data?.retryAfter
					? `Too many attempts. Try again in ${data.retryAfter}s.`
					: "Authentication failed."
			);
		};

		const onPasskeyRequired = (data: {
			verify?: PasskeyRequestOptions;
			enroll?: PasskeyCreationOptions;
		}) => {
			finish();
			message.value = "";
			step.value = data.verify ? "verify" : "enroll";
			stepOptions = data.verify ?? data.enroll ?? null;
		};

		const onStep = async () => {
			if (!stepOptions) {
				return;
			}

			const waiting = start();
			message.value = "";
			let response: unknown;

			try {
				response =
					step.value === "verify"
						? await startAuthentication({
								optionsJSON: stepOptions,
							})
						: await startRegistration({
								optionsJSON: stepOptions as PasskeyCreationOptions,
							});
			} catch {
				return waiting() ? fail("Cancelled.") : undefined;
			}

			if (!waiting()) {
				return;
			}

			socket.emit("auth:passkey:second", response);
		};

		const cancelStep = () => {
			step.value = null;
			stepOptions = null;
			message.value = "";
			password.value = "";
		};

		const onPasskey = () => {
			const waiting = start();
			message.value = "";

			socket.once("auth:passkey:options", async (data) => {
				if (!waiting()) {
					return;
				}

				if (!data.options) {
					return fail("Passkeys aren't available.");
				}

				let response: unknown;

				try {
					response = await startAuthentication({optionsJSON: data.options});
				} catch {
					return waiting() ? fail("Passkey sign-in cancelled.") : undefined;
				}

				if (!waiting()) {
					return;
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

			if (!passwordShown.value || !username.value || !password.value) {
				return;
			}

			start();
			message.value = "";

			const values = {
				user: username.value,
				password: password.value,
			};

			storage.set("user", values.user);

			socket.emit("auth:perform", values);
		};

		onMounted(() => {
			socket.on("auth:failed", onAuthFailed);
			socket.on("auth:passkey:required", onPasskeyRequired);
		});

		onBeforeUnmount(() => {
			socket.off("auth:failed", onAuthFailed);
			socket.off("auth:passkey:required", onPasskeyRequired);
		});

		return {
			inFlight,
			message,
			passwordShown,
			passkeysShown,
			oidcName,
			step,
			onStep,
			cancelStep,
			onPasskey,
			username,
			password,
			onSubmit,
		};
	},
});
</script>
