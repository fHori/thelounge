<template>
	<div>
		<h1 class="settings-page-title">Notifications</h1>

		<SettingCard title="On this device">
			<SettingToggle
				name="desktopNotifications"
				label="Browser notifications"
				description="For mentions and direct messages, while The Lounge is open"
				:checked="store.state.settings.desktopNotifications"
				:disabled="store.state.desktopNotificationState === 'nohttps'"
			>
				<div
					v-if="store.state.desktopNotificationState === 'unsupported'"
					class="setting-note"
				>
					Not supported in this browser
				</div>
				<div v-if="store.state.desktopNotificationState === 'nohttps'" class="setting-note">
					Needs an HTTPS connection
				</div>
				<div v-if="store.state.desktopNotificationState === 'blocked'" class="setting-note">
					Blocked in this browser's site settings
				</div>
			</SettingToggle>
			<SettingToggle
				name="notification"
				label="Play a sound"
				:checked="store.state.settings.notification"
			>
				<template v-slot:action>
					<button
						id="play"
						type="button"
						class="setting-quiet-button"
						@click.prevent="playNotification"
					>
						Test
					</button>
				</template>
			</SettingToggle>
			<SettingToggle
				name="notifyAllMessages"
				label="Notify for every message"
				description="Not only mentions and direct messages"
				:checked="store.state.settings.notifyAllMessages"
			/>
		</SettingCard>

		<SettingCard v-if="!store.state.serverConfiguration?.public" title="Push">
			<div class="setting-action-row" data-setting="pushNotifications">
				<div class="setting-row-text">
					<div class="setting-row-label">Push notifications</div>
					<div class="setting-row-description">Even when The Lounge isn't open</div>
					<div
						v-if="store.state.pushNotificationState === 'nohttps'"
						class="setting-note"
					>
						Needs an HTTPS connection
					</div>
					<div
						v-if="store.state.pushNotificationState === 'unsupported'"
						class="setting-note"
					>
						Not supported in this browser
					</div>
				</div>
				<button
					v-if="
						store.state.pushNotificationState !== 'nohttps' &&
						store.state.pushNotificationState !== 'unsupported'
					"
					id="pushNotifications"
					type="button"
					class="btn btn-small"
					:disabled="
						store.state.pushNotificationState !== 'supported' &&
						store.state.pushNotificationState !== 'subscribed'
					"
					@click="onPushButtonClick"
				>
					<template v-if="store.state.pushNotificationState === 'subscribed'">
						Turn off
					</template>
					<template v-else-if="store.state.pushNotificationState === 'loading'">
						Loading…
					</template>
					<template v-else>Turn on</template>
				</button>
			</div>
		</SettingCard>

		<SettingCard v-if="!store.state.serverConfiguration?.public" title="Highlights">
			<div class="setting-row" data-setting="highlights">
				<div class="setting-row-text">
					<label for="highlights" class="setting-row-label">Also highlight</label
					><SettingHelp
						text="Words or phrases that count as a mention, separated by commas"
						:open="help === 'highlights'"
						@toggle="help = help === 'highlights' ? '' : 'highlights'"
					/>
					<div v-if="help === 'highlights'" class="setting-row-description">
						Words or phrases that count as a mention, separated by commas
					</div>
				</div>
				<input
					id="highlights"
					:value="store.state.settings.highlights"
					type="text"
					name="highlights"
					class="input"
					autocomplete="off"
					placeholder="word, some phrase"
				/>
			</div>
			<div class="setting-row" data-setting="highlightExceptions">
				<div class="setting-row-text">
					<label for="highlightExceptions" class="setting-row-label"
						>Never highlight</label
					><SettingHelp
						text="Words that never count as a mention, separated by commas"
						:open="help === 'exceptions'"
						@toggle="help = help === 'exceptions' ? '' : 'exceptions'"
					/>
					<div v-if="help === 'exceptions'" class="setting-row-description">
						Words that never count as a mention, separated by commas
					</div>
				</div>
				<input
					id="highlightExceptions"
					:value="store.state.settings.highlightExceptions"
					type="text"
					name="highlightExceptions"
					class="input"
					autocomplete="off"
					placeholder="bot, service"
				/>
			</div>
		</SettingCard>
	</div>
</template>

<script lang="ts">
import {defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import webpush from "../../js/webpush";
import SettingCard from "./SettingCard.vue";
import SettingHelp from "./SettingHelp.vue";
import SettingToggle from "./SettingToggle.vue";

export default defineComponent({
	name: "NotificationSettings",
	components: {
		SettingCard,
		SettingHelp,
		SettingToggle,
	},
	setup() {
		const store = useStore();

		const playNotification = () => {
			const pop = new Audio();
			pop.src = new URL("../../audio/pop.wav", import.meta.url).href;

			// eslint-disable-next-line
			pop.play();
		};

		const onPushButtonClick = () => {
			webpush.togglePushSubscription();
		};

		return {
			store,
			help: ref(""),
			playNotification,
			onPushButtonClick,
		};
	},
});
</script>
