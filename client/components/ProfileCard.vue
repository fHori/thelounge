<template>
	<div
		class="profile-card"
		:class="{'profile-card-plain': plain}"
		:data-name="nick"
		:data-status="status"
		:data-picture="pictureLoading ? 'loading' : undefined"
		:style="profileColor ? {'--profile-color': profileColor} : undefined"
	>
		<div class="profile-banner" :class="nickColor" />
		<span
			class="user profile-avatar"
			:class="nickColor"
			:data-name="nick"
			:style="avatarStyle(network.uuid, nick)"
			aria-hidden="true"
		/>
		<img v-if="corePicture" class="profile-picture" :src="corePicture" alt="" />
		<div v-if="about?.status" class="profile-custom-status">
			<span>{{ about.status }}</span>
		</div>
		<div class="profile-names">
			<div class="profile-nick">{{ nick }}</div>
			<div v-if="about?.displayName" class="profile-display-name">
				{{ about.displayName }}
			</div>
			<div v-if="profile?.ident && profile?.hostname" class="profile-mask">
				{{ profile.ident }}@{{ profile.hostname }}
			</div>
			<div v-if="about?.pronouns" class="profile-pronouns" title="Pronouns">
				{{ about.pronouns }}
			</div>
		</div>
		<div v-if="badges.length" class="profile-badges">
			<span v-for="badge in badges" :key="badge" class="profile-badge">{{ badge }}</span>
		</div>

		<div v-if="firstLoad" class="profile-loading" role="status" aria-label="Loading profile">
			<div v-for="n in 3" :key="n" class="profile-section" aria-hidden="true">
				<span class="profile-skeleton" /><span class="profile-skeleton" />
			</div>
		</div>
		<div v-else-if="!profile" class="profile-status">
			{{ isConnected ? "Not online right now." : "Not connected to the network." }}
		</div>

		<template v-if="profile">
			<section v-if="profile.away" class="profile-section">
				<h3>Away</h3>
				<p>{{ profile.away }}</p>
			</section>
			<section v-if="profile.realName" class="profile-section">
				<h3>Real name</h3>
				<p>{{ profile.realName }}</p>
			</section>
			<section v-if="profile.account" class="profile-section">
				<h3>Account</h3>
				<p>{{ profile.account }}</p>
			</section>
			<section v-if="profile.logon || profile.idle !== undefined" class="profile-section">
				<h3>Online since</h3>
				<p>
					<template v-if="profile.logon">{{ formatDate(profile.logon) }}</template>
					<template v-if="profile.idle !== undefined">
						<span class="profile-dim">
							{{ profile.logon ? " · " : "" }}idle
							{{ formatIdle(profile.idle) }}</span
						>
					</template>
				</p>
			</section>
			<section v-if="channels.length" class="profile-section">
				<h3>Channels</h3>
				<div class="profile-channels">
					<button
						v-for="chan in channels"
						:key="chan.name"
						type="button"
						class="profile-channel"
						:class="{shared: chan.shared}"
						:title="chan.shared ? `Open ${chan.name}` : `Join ${chan.name}`"
						@click="openChannel(chan.name)"
					>
						{{ chan.prefix }}{{ chan.name }}
					</button>
				</div>
			</section>
			<section v-if="profile.server" class="profile-section">
				<h3>Server</h3>
				<p>
					{{ profile.server
					}}<span v-if="profile.serverInfo" class="profile-dim">
						· {{ profile.serverInfo }}</span
					>
				</p>
			</section>
		</template>

		<section v-if="about?.homepage" class="profile-section">
			<h3>Homepage</h3>
			<p>
				<a :href="about.homepage" target="_blank" rel="noopener noreferrer">{{
					about.homepage.replace(/^https?:\/\/|\/$/g, "")
				}}</a>
			</p>
		</section>

		<div class="profile-actions">
			<button
				v-if="trackerProfile"
				type="button"
				class="btn profile-action"
				@click="openProfile"
			>
				View tracker profile
			</button>
			<button
				v-if="!firstLoad"
				type="button"
				class="profile-refresh"
				:class="{'btn btn-small profile-action': !plain}"
				:title="plain ? refreshLabels[refreshState] : undefined"
				:disabled="refreshState === 'busy' || undefined"
				:data-refresh="refreshState"
				@click="refresh"
			>
				{{ refreshLabels[refreshState] }}
			</button>
		</div>
		<slot />
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, PropType, ref, watch} from "vue";
import {avatarLookupRuns, avatarStyle, avatarUrl, coreAvatarUrl} from "../js/avatars";
import {avatarColor} from "../js/helpers/avatarColor";
import {getProfile} from "../js/profiles";
import {themeLaysOut} from "../js/features";
import {runProfileRefresh} from "../js/profileRefreshHooks";
import {hasTrackerProfile, openTrackerProfile} from "../js/helpers/openTrackerProfile";
import {lookupUser, userMetadata} from "../js/metadata";
import {nickColorClass} from "../js/nickColor";
import socket from "../js/socket";
import {switchToChannel} from "../js/router";
import {ChanState, ChanType} from "../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../js/types";

const refreshLabels = {
	idle: "Refresh",
	busy: "Refreshing…",
	done: "Updated",
	failed: "Couldn't refresh",
};

// The server answers from its cache for a few seconds, so an answer can come at
// once: the button stays busy this long, then says how it went for a moment
const minBusyMs = 600;
const resultMs = 2000;

export default defineComponent({
	name: "ProfileCard",
	props: {
		network: {type: Object as PropType<ClientNetwork>, required: true},
		channel: {type: Object as PropType<ClientChan>, required: true},
		nick: {type: String, required: true},
	},
	setup(props) {
		// Refresh is an icon in the corner, unless the theme has its own card
		const plain = computed(() => !themeLaysOut("profilePanel"));
		const entry = computed(() => getProfile(props.channel.id, props.nick));
		const profile = computed(() => entry.value.profile);
		const firstLoad = computed(() => entry.value.loading && !profile.value);
		const isConnected = computed(() => props.network.status.connected);
		const nickColor = computed(() => nickColorClass(props.network.uuid, props.nick));
		// What they set on IRC themselves
		const about = computed(() => userMetadata(props.network.uuid, props.nick));
		watch(
			() => [props.network.uuid, props.nick],
			() => lookupUser(props.network.uuid, props.nick),
			{immediate: true}
		);

		// For themes to draw on the picture. Not set until it's known
		const status = computed(() => {
			if (!isConnected.value || firstLoad.value) {
				return undefined;
			}

			if (!profile.value) {
				return "offline";
			}

			return profile.value.away ? "away" : "online";
		});

		// The picture's main colour as --profile-color, for themes' banners
		const picture = computed(() => avatarUrl(props.network.uuid, props.nick));
		const corePicture = computed(() => coreAvatarUrl(props.network.uuid, props.nick));
		const profileColor = ref<string | null>(null);
		// The picture profileColor is from, once that has loaded
		const coloredPicture = ref<string | null>(null);
		const pictureLoading = computed(
			() =>
				avatarLookupRuns(props.network.uuid, props.nick) ||
				picture.value !== coloredPicture.value
		);

		watch(
			picture,
			async (url) => {
				// Not the colour of whoever the card showed before
				profileColor.value = null;
				const color = url ? await avatarColor(url) : null;

				if (url === picture.value) {
					profileColor.value = color;
					coloredPicture.value = url;
				}
			},
			{immediate: true}
		);

		const badges = computed(() => {
			const p = profile.value;
			const list: string[] = [];

			if (p?.operator) {
				list.push("IRC operator");
			}

			if (p?.bot || about.value?.bot) {
				list.push("Bot");
			}

			if (p?.secure) {
				list.push("Secure connection");
			}

			return list;
		});

		// "@#dev +#help" → shared channels first
		const channels = computed(() => {
			const joined = new Set(
				props.network.channels
					.filter((c) => c.type === ChanType.CHANNEL && c.state === ChanState.JOINED)
					.map((c) => c.name.toLowerCase())
			);

			return (profile.value?.channels || "")
				.split(/\s+/)
				.filter(Boolean)
				.map((raw) => {
					const at = raw.search(/[#&!+]/);
					const name = at >= 0 ? raw.slice(at) : raw;
					const prefix = at > 0 ? raw.slice(0, at) : "";
					return {name, prefix, shared: joined.has(name.toLowerCase())};
				})
				.sort(
					(a, b) => Number(b.shared) - Number(a.shared) || a.name.localeCompare(b.name)
				);
		});

		const trackerProfile = computed(() =>
			hasTrackerProfile(props.network, props.channel, props.nick)
		);

		const openProfile = () => openTrackerProfile(props.network, props.channel, props.nick);

		const refreshStep = ref<"" | "waiting" | "done" | "failed">("");
		const minBusyOver = ref(false);
		// Packages still at it (a picture being fetched again)
		const packagesDone = ref(true);
		let packagesFailed = false;
		let refreshCount = 0;
		let refreshTimer: ReturnType<typeof setTimeout> | undefined;

		const resetRefresh = () => {
			clearTimeout(refreshTimer);
			refreshCount++;
			packagesDone.value = true;
			refreshStep.value = "";
		};

		const refresh = () => {
			resetRefresh();
			refreshStep.value = "waiting";
			minBusyOver.value = false;
			refreshTimer = setTimeout(() => (minBusyOver.value = true), minBusyMs);
			getProfile(props.channel.id, props.nick, true);

			const count = refreshCount;
			packagesDone.value = false;
			void runProfileRefresh(props.network, props.channel, props.nick).then((ok) => {
				if (count === refreshCount) {
					packagesFailed = !ok;
					packagesDone.value = true;
				}
			});
		};

		watch([() => entry.value.loading, minBusyOver, packagesDone], ([loading, over, done]) => {
			if (refreshStep.value === "waiting" && over && done && !loading) {
				refreshStep.value = entry.value.failed || packagesFailed ? "failed" : "done";
				refreshTimer = setTimeout(resetRefresh, resultMs);
			}
		});

		watch(() => [props.channel.id, props.nick], resetRefresh);
		onBeforeUnmount(resetRefresh);

		const refreshState = computed(() => {
			if (entry.value.loading || refreshStep.value === "waiting") {
				return "busy";
			}

			return refreshStep.value || "idle";
		});

		const openChannel = (name: string) => {
			const existing = props.network.channels.find(
				(c) => c.name.toLowerCase() === name.toLowerCase()
			);

			if (existing && existing.state === ChanState.JOINED) {
				switchToChannel(existing);
			} else {
				socket.emit("input", {target: props.channel.id, text: `/join ${name}`});
			}
		};

		const formatDate = (unix: number) =>
			new Date(unix * 1000).toLocaleDateString(undefined, {
				year: "numeric",
				month: "short",
				day: "numeric",
			});

		const formatIdle = (seconds: number) => {
			if (seconds < 60) {
				return `${seconds}s`;
			}

			if (seconds < 3600) {
				return `${Math.floor(seconds / 60)}m`;
			}

			if (seconds < 86400) {
				return `${Math.floor(seconds / 3600)}h`;
			}

			return `${Math.floor(seconds / 86400)}d`;
		};

		return {
			plain,
			avatarStyle,
			corePicture,
			profileColor,
			pictureLoading,
			entry,
			profile,
			firstLoad,
			isConnected,
			nickColor,
			about,
			status,
			badges,
			channels,
			trackerProfile,
			openProfile,
			refresh,
			refreshState,
			refreshLabels,
			openChannel,
			formatDate,
			formatIdle,
		};
	},
});
</script>
