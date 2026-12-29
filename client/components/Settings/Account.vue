<template>
	<div>
		<h1 class="settings-page-title">Account</h1>

		<SettingCard
			v-if="
				!store.state.serverConfiguration?.ldapEnabled &&
				store.state.serverConfiguration?.passwordSignIn !== false
			"
			title="Password"
			title-id="label-change-password"
			role="group"
			aria-labelledby="label-change-password"
		>
			<div class="setting-block" data-setting="password">
				<div class="password-container">
					<label for="current-password" class="sr-only">Current password</label>
					<RevealPassword v-slot:default="slotProps">
						<input
							id="current-password"
							v-model="old_password"
							autocomplete="current-password"
							:type="slotProps.isVisible ? 'text' : 'password'"
							name="old_password"
							class="input"
							placeholder="Current password"
						/>
					</RevealPassword>
				</div>
				<div class="password-container">
					<label for="new-password" class="sr-only">New password</label>
					<RevealPassword v-slot:default="slotProps">
						<input
							id="new-password"
							v-model="new_password"
							:type="slotProps.isVisible ? 'text' : 'password'"
							name="new_password"
							autocomplete="new-password"
							class="input"
							placeholder="New password"
						/>
					</RevealPassword>
				</div>
				<div class="password-container">
					<label for="new-password-verify" class="sr-only">Repeat new password</label>
					<RevealPassword v-slot:default="slotProps">
						<input
							id="new-password-verify"
							v-model="verify_password"
							:type="slotProps.isVisible ? 'text' : 'password'"
							name="verify_password"
							autocomplete="new-password"
							class="input"
							placeholder="Repeat new password"
						/>
					</RevealPassword>
				</div>
			</div>
			<div class="setting-action-row">
				<div class="setting-row-text">
					<div
						v-if="passwordChangeStatus && passwordChangeStatus.success"
						class="feedback success"
					>
						Password changed
					</div>
					<div
						v-else-if="passwordChangeStatus && passwordChangeStatus.error"
						class="feedback error"
					>
						{{
							passwordChangeStatus.error === "throttled" &&
							passwordChangeStatus.retryAfter
								? `Too many attempts. Try again in ${passwordChangeStatus.retryAfter}s.`
								: passwordErrors[passwordChangeStatus.error]
						}}
					</div>
				</div>
				<button type="submit" class="btn btn-small" @click.prevent="changePassword">
					Change password
				</button>
			</div>
		</SettingCard>

		<Passkeys v-if="store.state.serverConfiguration?.passkeys" />

		<SingleSignOn
			v-if="store.state.serverConfiguration?.oidc"
			:name="store.state.serverConfiguration.oidc.name"
		/>

		<SettingCard title="Away">
			<div class="setting-row" data-setting="awayMessage">
				<div class="setting-row-text">
					<label for="awayMessage" class="setting-row-label">Away message</label
					><SettingHelp
						text="Set automatically while no browser has The Lounge open"
						:open="awayHelp"
						@toggle="awayHelp = !awayHelp"
					/>
					<div v-if="awayHelp" class="setting-row-description">
						Set automatically while no browser has The Lounge open
					</div>
				</div>
				<input
					id="awayMessage"
					:value="store.state.settings.awayMessage"
					type="text"
					name="awayMessage"
					class="input"
					placeholder="Away"
				/>
			</div>
		</SettingCard>

		<SettingCard title="Settings sync">
			<SettingToggle
				name="syncSettings"
				label="Same settings on all your devices"
				:checked="store.state.settings.syncSettings"
			/>
			<template v-if="!store.state.settings.syncSettings">
				<div v-if="store.state.serverHasSettings" class="setting-action-row">
					<div class="setting-row-text">
						<div class="setting-row-description">
							Turning sync on replaces this browser's settings with the ones saved on
							the server.
						</div>
					</div>
					<button type="button" class="btn btn-small" @click="onForceSyncClick">
						Sync and turn on
					</button>
				</div>
				<div v-else class="setting-section-intro">
					Nothing synced yet: turning it on uploads this browser's settings.
				</div>
			</template>
		</SettingCard>

		<SettingCard class="session-list" title="Sessions" role="group">
			<h3>This browser</h3>
			<Session v-if="currentSession" :session="currentSession" :class="'current-session'" />

			<template v-if="activeSessions.length > 0">
				<h3>Active now</h3>
				<Session
					v-for="session in activeSessions"
					:key="session.token"
					:session="session"
				/>
			</template>

			<h3>Other sessions</h3>
			<p v-if="store.state.sessions.length === 0" class="setting-section-intro">Loading…</p>
			<p v-else-if="otherSessions.length === 0" class="setting-section-intro">
				You're not signed in anywhere else.
			</p>
			<Session
				v-for="session in shownOtherSessions"
				v-else
				:key="session.token"
				:session="session"
			/>

			<div v-if="activeSessions.length + otherSessions.length > 1" class="setting-action-row">
				<button
					v-if="otherSessions.length > collapsedSessionCount"
					type="button"
					class="btn btn-small"
					@click="showAllSessions = !showAllSessions"
				>
					{{ showAllSessions ? "Show fewer" : `Show ${hiddenSessionCount} more` }}
				</button>
				<button
					v-if="activeSessions.length + otherSessions.length > 1"
					type="button"
					class="btn btn-small"
					@click="onSignOutOthersClick"
				>
					Sign out all other sessions
				</button>
			</div>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import eventbus from "../../js/eventbus";
import socket from "../../js/socket";
import RevealPassword from "../RevealPassword.vue";
import Passkeys from "./Passkeys.vue";
import Session from "../Session.vue";
import SettingCard from "./SettingCard.vue";
import SettingHelp from "./SettingHelp.vue";
import SettingToggle from "./SettingToggle.vue";
import SingleSignOn from "./SingleSignOn.vue";
import {computed, defineComponent, onMounted, ref} from "vue";
import {useStore} from "../../js/store";

export default defineComponent({
	name: "UserSettings",
	components: {
		Passkeys,
		RevealPassword,
		Session,
		SettingCard,
		SettingHelp,
		SettingToggle,
		SingleSignOn,
	},
	setup() {
		const store = useStore();

		const passwordErrors = {
			missing_fields: "Fill in all three fields",
			password_mismatch: "The new passwords don't match",
			password_incorrect: "That's not your current password",
			update_failed: "Couldn't change your password",
			throttled: "Too many attempts. Try again later.",
		};

		type PasswordChangeResponse = {
			success: boolean;
			error: keyof typeof passwordErrors;
			retryAfter?: number;
		};

		const passwordChangeStatus = ref<PasswordChangeResponse>();

		const old_password = ref("");
		const new_password = ref("");
		const verify_password = ref("");

		const currentSession = computed(() => {
			return store.state.sessions.find((item) => item.current);
		});

		const activeSessions = computed(() => {
			return store.state.sessions.filter((item) => !item.current && item.active > 0);
		});

		const otherSessions = computed(() => {
			return store.state.sessions
				.filter((item) => !item.current && !item.active)
				.sort((a, b) => b.lastUse - a.lastUse);
		});

		// Long lists bury the sign-out button: show the most recent few by default
		const collapsedSessionCount = 5;
		const showAllSessions = ref(false);

		const shownOtherSessions = computed(() => {
			return showAllSessions.value
				? otherSessions.value
				: otherSessions.value.slice(0, collapsedSessionCount);
		});

		const hiddenSessionCount = computed(() => {
			return otherSessions.value.length - shownOtherSessions.value.length;
		});

		onMounted(() => {
			socket.emit("sessions:get");
		});

		const onSignOutOthersClick = () => {
			const count = activeSessions.value.length + otherSessions.value.length;

			eventbus.emit(
				"confirm-dialog",
				{
					title: "Sign out other sessions",
					text: `Sign out ${count} other ${count === 1 ? "session" : "sessions"}? This browser stays signed in.`,
					button: "Sign out",
				},
				(result: boolean) => {
					if (result) {
						socket.emit("sessions:sign-out-others");
					}
				}
			);
		};

		const awayHelp = ref(false);

		const onForceSyncClick = () => {
			store.dispatch("settings/syncAll", true).catch((e) => {
				// eslint-disable-next-line no-console
				console.error(e);
			});

			store
				.dispatch("settings/update", {
					name: "syncSettings",
					value: true,
					sync: true,
				})
				.catch((e) => {
					// eslint-disable-next-line no-console
					console.error(e);
				});
		};

		const changePassword = () => {
			const data = {
				old_password: old_password.value,
				new_password: new_password.value,
				verify_password: verify_password.value,
			};

			if (!data.old_password || !data.new_password || !data.verify_password) {
				passwordChangeStatus.value = {
					success: false,
					error: "missing_fields",
				};
				return;
			}

			if (data.new_password !== data.verify_password) {
				passwordChangeStatus.value = {
					success: false,
					error: "password_mismatch",
				};
				return;
			}

			socket.once("change-password", (response) => {
				// TODO type
				passwordChangeStatus.value = response as PasswordChangeResponse;
			});

			socket.emit("change-password", data);
		};

		return {
			store,
			awayHelp,
			onForceSyncClick,
			onSignOutOthersClick,
			passwordChangeStatus,
			passwordErrors,
			currentSession,
			activeSessions,
			otherSessions,
			shownOtherSessions,
			hiddenSessionCount,
			collapsedSessionCount,
			showAllSessions,
			changePassword,
			old_password,
			new_password,
			verify_password,
		};
	},
});
</script>
