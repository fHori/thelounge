<template>
	<!-- "All conversations in one place" (the homeDms feature): every network's DMs -->
	<div class="home" :class="{open: store.state.homeOpen}">
		<button
			type="button"
			class="home-button"
			:class="{'has-unread': unreadCount > 0, collapsed: isCollapsed}"
			:aria-pressed="collapsible ? undefined : store.state.homeOpen ? 'true' : 'false'"
			:aria-expanded="collapsible ? (isCollapsed ? 'false' : 'true') : undefined"
			aria-label="Direct messages"
			title="Direct messages"
			@click="openHome"
		>
			<span v-if="unreadCount > 0" class="home-unread badge highlight">{{
				unreadCount
			}}</span>
		</button>
		<div class="home-dms" role="region" aria-label="Direct messages of all networks">
			<div class="home-dms-header">Direct Messages</div>
			<button
				v-if="quickSwitcherOn"
				type="button"
				class="quick-switcher-open"
				@click="store.commit('quickSwitcherOpen', true)"
			>
				Find or start a conversation
			</button>
			<input
				v-if="rows.length > 5 && !quickSwitcherOn && !isCollapsed"
				v-model="filterText"
				type="text"
				class="home-dms-filter input"
				placeholder="Find a conversation"
				aria-label="Find a conversation"
			/>
			<div
				v-for="row in shown"
				:key="row.channel.id"
				class="home-dm-row"
				:data-network="row.network.uuid"
				:data-network-name="row.network.name"
			>
				<Channel
					:data-item="row.channel.id"
					:channel="row.channel"
					:network="row.network"
					:active="
						store.state.activeChannel &&
						row.channel === store.state.activeChannel.channel
					"
				/>
			</div>
			<p v-if="rows.length === 0 && !isCollapsed" class="home-dms-empty">
				No direct messages yet. They show up here when someone messages you.
			</p>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useStore} from "../js/store";
import storage from "../js/localStorage";
import {feature, themeLaysOut} from "../js/features";
import {ChanType} from "../../shared/types/chan";
import Channel from "./Channel.vue";

const collapsedKey = "thelounge.state.homeDmsCollapsed";

export default defineComponent({
	name: "HomeDirectMessages",
	components: {Channel},
	setup() {
		const store = useStore();
		const filterText = ref("");

		const lastTime = (c: {messages: {time: Date | string | number}[]}) => {
			const last = c.messages[c.messages.length - 1];
			return last ? new Date(last.time).getTime() || 0 : 0;
		};

		// Every network's private messages, most recent conversation first
		const rows = computed(() =>
			store.state.networks
				.flatMap((network) =>
					network.channels
						.filter((channel) => channel.type === ChanType.QUERY)
						.map((channel) => ({
							network,
							channel,
							// The open conversation stays on top until it has messages
							time:
								lastTime(channel) ||
								(channel === store.state.activeChannel?.channel ? Infinity : 0),
						}))
				)
				.sort(
					(a, b) =>
						(b.time === a.time ? 0 : b.time > a.time ? 1 : -1) ||
						a.channel.name.localeCompare(b.channel.name)
				)
		);

		// The button opens the list where a theme has a place of its own for it.
		// In the plain sidebar the list is always there, so it folds instead.
		const collapsible = computed(() => !themeLaysOut("homeDms"));
		const collapsed = ref(storage.get(collapsedKey) === "true");
		const isCollapsed = computed(() => collapsible.value && collapsed.value);

		const shown = computed(() => {
			// Folded, the open one stays; the button counts the unread ones
			if (isCollapsed.value) {
				return rows.value.filter(
					({channel}) => channel === store.state.activeChannel?.channel
				);
			}

			const needle = filterText.value.trim().toLowerCase();
			return needle
				? rows.value.filter((r) => r.channel.name.toLowerCase().includes(needle))
				: rows.value;
		});

		const unreadCount = computed(
			() => rows.value.filter((r) => r.channel.unread > 0 && !r.channel.muted).length
		);

		const openHome = () => {
			if (collapsible.value) {
				collapsed.value = !collapsed.value;
				storage.set(collapsedKey, String(collapsed.value));
			} else {
				store.commit("homeOpen", !store.state.homeOpen);
			}
		};

		const quickSwitcherOn = computed(() => feature("quickSwitcher"));

		return {
			store,
			filterText,
			rows,
			shown,
			unreadCount,
			openHome,
			quickSwitcherOn,
			collapsible,
			isCollapsed,
		};
	},
});
</script>
