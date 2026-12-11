<template>
	<div id="chat-container" class="window">
		<div id="chat">
			<div class="chat-view discover" data-type="special" aria-label="Discover channels">
				<div class="header">
					<SidebarToggle />
					<span class="title">Discover</span>
				</div>
				<div class="chat-content">
					<div class="chat">
						<div class="messages">
							<div class="msg">
								<div class="channel-browser">
									<div class="channel-browser-header">
										<h2 class="channel-browser-title">
											Channels on all networks
										</h2>
										<span class="channel-browser-count">
											{{ listed.length }}
											{{ listed.length === 1 ? "channel" : "channels" }}
										</span>
										<button
											type="button"
											class="channel-browser-reload"
											:class="{loading: loadingNetworks.length > 0}"
											:disabled="loadingNetworks.length > 0"
											:aria-label="
												loadingNetworks.length ? 'Refreshing' : 'Refresh'
											"
											:title="
												loadingNetworks.length ? 'Refreshing' : 'Refresh'
											"
											@click="refresh"
										/>
									</div>

									<div class="channel-browser-tools">
										<input
											v-model="search"
											type="search"
											class="input channel-browser-search"
											placeholder="Search channels or networks"
											aria-label="Search channels by name or topic"
											autocomplete="off"
										/>
										<label class="channel-browser-sort">
											<span class="sr-only">Sort by</span>
											<select v-model="sort" class="input">
												<option value="users">Most users</option>
												<option value="name">Name</option>
											</select>
										</label>
										<div ref="viewMenu" class="channel-browser-view">
											<button
												type="button"
												class="input channel-browser-view-toggle"
												aria-haspopup="true"
												:aria-expanded="viewOpen ? 'true' : 'false'"
												@click="viewOpen = !viewOpen"
											>
												View
											</button>
											<div
												v-if="viewOpen"
												class="channel-browser-view-menu"
												@keydown.escape="viewOpen = false"
											>
												<label v-for="opt in viewOptions" :key="opt.key">
													<span>{{ opt.label }}</span>
													<span class="setting-toggle">
														<input
															v-model="view[opt.key]"
															type="checkbox"
														/>
														<span class="toggle-track"
															><span class="toggle-thumb"
														/></span>
													</span>
												</label>
											</div>
										</div>
									</div>

									<section
										v-for="group in groups"
										:key="group.network?.uuid || 'all'"
										class="channel-browser-section"
									>
										<button
											v-if="group.network"
											type="button"
											class="channel-browser-section-header"
											:aria-expanded="
												view.collapsed.includes(group.network.uuid)
													? 'false'
													: 'true'
											"
											@click="toggleCollapsed(group.network.uuid)"
										>
											<span
												class="channel-browser-chevron"
												aria-hidden="true"
											/>
											<span class="channel-browser-section-name">{{
												group.network.name
											}}</span>
											<span class="channel-browser-section-count">{{
												group.rows.length
											}}</span>
										</button>
										<ul
											v-if="
												!group.network ||
												!view.collapsed.includes(group.network.uuid)
											"
											class="channel-browser-list"
											:aria-busy="group.skeletons ? 'true' : 'false'"
										>
											<li
												v-for="n in group.skeletons"
												:key="'skeleton' + n"
												class="channel-browser-item channel-browser-skeleton"
												aria-hidden="true"
											>
												<span class="channel-browser-name"
													><span
														:style="{
															width: 60 + ((n * 37) % 90) + 'px',
														}"
												/></span>
												<span class="channel-browser-meta"
													><span
														:style="{
															width: 120 + ((n * 53) % 220) + 'px',
														}"
												/></span>
											</li>
											<li
												v-for="row in group.rows"
												:key="row.id"
												class="channel-browser-item"
												:class="{joined: row.joined, secret: row.secret}"
											>
												<span
													v-if="row.secret"
													class="channel-browser-name"
												>
													<span
														class="channel-browser-lock"
														aria-hidden="true"
													/>
													<span class="channel-browser-label"
														>Private channel</span
													>
													<span
														v-if="!group.network"
														class="channel-browser-network"
														>{{ row.network.name }}</span
													>
												</span>
												<button
													v-else
													type="button"
													class="channel-browser-name"
													@click="row.joined ? open(row) : join(row)"
												>
													<span
														class="channel-browser-icon"
														aria-hidden="true"
													/>
													<span class="channel-browser-label">{{
														row.channel
													}}</span>
													<span
														v-if="!group.network"
														class="channel-browser-network"
														>{{ row.network.name }}</span
													>
												</button>
												<div class="channel-browser-meta">
													<span class="channel-browser-users">
														{{ row.num_users }}
														{{ row.num_users === 1 ? "user" : "users" }}
													</span>
													<span
														v-if="row.topic"
														class="channel-browser-topic"
													>
														<ParsedMessage
															:network="row.network"
															:text="row.topic"
														/>
													</span>
												</div>
												<button
													v-if="!row.secret"
													type="button"
													class="channel-browser-join"
													:class="{
														pending: pending.has(
															row.network.uuid,
															row.key
														),
													}"
													:aria-pressed="row.joined ? 'true' : 'false'"
													:aria-label="
														row.joined
															? `Joined ${row.channel}`
															: `Join ${row.channel}`
													"
													:title="row.joined ? 'Joined' : 'Join'"
													@click="row.joined ? open(row) : join(row)"
												>
													{{ row.joined ? "Joined" : "Join" }}
												</button>
											</li>
										</ul>
									</section>
									<p
										v-if="!loadingNetworks.length && shown.length === 0"
										class="channel-browser-status"
									>
										{{
											search
												? `No channels match “${search}”.`
												: "No channels listed."
										}}
									</p>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref, watch} from "vue";
import {useStore} from "../../js/store";
import socket from "../../js/socket";
import {switchToChannel} from "../../js/router";
import {joinQuietly} from "../../js/quietJoins";
import {usePendingJoins} from "../../js/pendingJoins";
import {ChanState, ChanType, SpecialChanType} from "../../../shared/types/chan";
import type {ClientNetwork} from "../../js/types";
import SidebarToggle from "../SidebarToggle.vue";
import ParsedMessage from "../ParsedMessage.vue";

type Listed = {channel: string; num_users?: number; topic?: string};

// The last list each network sent, shown while a refresh is on its way
const lastLists = new Map<string, Listed[]>();

const VIEW_KEY = "thelounge.discover.view";

// Servers list a private channel as "*", without its name or topic
type View = {grouped: boolean; secret: boolean; collapsed: string[]};

function loadView(): View {
	const view: View = {grouped: false, secret: false, collapsed: []};

	try {
		const saved = JSON.parse(localStorage.getItem(VIEW_KEY) || "{}");
		view.grouped = saved.grouped === true;
		view.secret = saved.secret === true;
		view.collapsed = Array.isArray(saved.collapsed) ? saved.collapsed : [];
	} catch {
		// Keep the defaults
	}

	return view;
}

/**
 * Channels on every connected network: runs the channel list on each and
 * shows them together (each network's list also stays in its own browser).
 */
export default defineComponent({
	name: "Discover",
	components: {SidebarToggle, ParsedMessage},
	setup() {
		const store = useStore();
		const search = ref("");
		const sort = ref<"users" | "name">("users");
		const pending = usePendingJoins();
		const view = reactive(loadView());
		const viewOpen = ref(false);
		const viewMenu = ref<HTMLElement | null>(null);

		watch(view, () => localStorage.setItem(VIEW_KEY, JSON.stringify(view)), {deep: true});

		const toggleCollapsed = (uuid: string) => {
			const i = view.collapsed.indexOf(uuid);

			if (i === -1) {
				view.collapsed.push(uuid);
			} else {
				view.collapsed.splice(i, 1);
			}
		};

		// The view menu closes on a click anywhere else
		const closeView = (e: Event) => {
			if (viewOpen.value && !viewMenu.value?.contains(e.target as Node)) {
				viewOpen.value = false;
			}
		};

		document.addEventListener("pointerdown", closeView);
		onBeforeUnmount(() => document.removeEventListener("pointerdown", closeView));

		const connected = computed(() => store.state.networks.filter((n) => n.status.connected));

		const listOf = (network: ClientNetwork) =>
			network.channels.find(
				(c) => c.type === ChanType.SPECIAL && c.special === SpecialChanType.CHANNELLIST
			);

		const hasList = (network: ClientNetwork) => Array.isArray(listOf(network)?.data);

		const loadingNetworks = computed(() => connected.value.filter((n) => !hasList(n)));

		const rows = computed(() =>
			connected.value.flatMap((network) => {
				let data = listOf(network)?.data;

				if (Array.isArray(data)) {
					lastLists.set(network.uuid, data as Listed[]);
				} else {
					data = lastLists.get(network.uuid);
				}

				const joined = new Set(
					network.channels
						.filter((c) => c.type === ChanType.CHANNEL && c.state === ChanState.JOINED)
						.map((c) => c.name.toLowerCase())
				);
				return Array.isArray(data)
					? (data as Listed[]).map((c, i) => ({
							...c,
							network,
							id: `${network.uuid}/${i}`,
							secret: c.channel === "*",
							key: c.channel.toLowerCase(),
							num_users: c.num_users || 0,
							joined: joined.has(c.channel.toLowerCase()),
						}))
					: [];
			})
		);

		const listed = computed(() =>
			view.secret ? rows.value : rows.value.filter((r) => !r.secret)
		);

		const shown = computed(() => {
			// Every word has to match the name, topic or network: "libera linux"
			const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
			const list = listed.value.filter((r) => {
				const text = `${r.key} ${r.topic || ""} ${r.network.name}`.toLowerCase();
				return words.every((w) => text.includes(w));
			});

			return sort.value === "name"
				? list.sort((a, b) => a.key.localeCompare(b.key))
				: list.sort((a, b) => b.num_users - a.num_users || a.key.localeCompare(b.key));
		});

		// Networks in sidebar order, each with its matching channels
		// Shimmer rows stand in for a network that has never sent its list
		const SKELETONS = 6;
		const waiting = (network: ClientNetwork) =>
			!hasList(network) && !lastLists.has(network.uuid);

		// Networks in sidebar order, each with its matching channels
		const groups = computed(() => {
			if (!view.grouped) {
				const skeletons = connected.value.some(waiting) ? SKELETONS : 0;
				return [{network: null, rows: shown.value, skeletons}];
			}

			return connected.value
				.map((network) => ({
					network,
					rows: shown.value.filter((r) => r.network === network),
					skeletons: waiting(network) ? SKELETONS : 0,
				}))
				.filter((g) => g.rows.length || g.skeletons);
		});

		// Each network's list window is created when its list starts; it opens in
		// the background so Discover stays shown
		const requestList = (network: ClientNetwork) => {
			// Long lists arrive in several updates
			joinQuietly(network.uuid, listOf(network)?.name || "Channel List", 60000);

			socket.emit("input", {target: network.channels[0].id, text: "/list"});
		};

		const refresh = () => {
			pending.clear();
			connected.value.forEach(requestList);
		};

		watch(rows, (list) => {
			for (const row of list) {
				if (row.joined) {
					pending.done(row.network.uuid, row.key);
				}
			}
		});

		const join = (row: {network: ClientNetwork; channel: string; key: string}) => {
			pending.add(row.network.uuid, row.channel);
			joinQuietly(row.network.uuid, row.channel);
			socket.emit("input", {
				target: row.network.channels[0].id,
				text: `/join ${row.channel}`,
			});
		};

		const open = (row: {network: ClientNetwork; key: string}) => {
			const chan = row.network.channels.find((c) => c.name.toLowerCase() === row.key);

			if (chan) {
				switchToChannel(chan);
			}
		};

		// Lists a network has already loaded are shown right away; the others are asked for
		onMounted(() => {
			for (const network of connected.value) {
				if (!Array.isArray(listOf(network)?.data)) {
					requestList(network);
				}
			}
		});

		const viewOptions = [
			{key: "grouped", label: "Group by network"},
			{key: "secret", label: "Private channels"},
		] as const;

		return {
			viewOptions,
			search,
			sort,
			view,
			viewOpen,
			viewMenu,
			pending,
			listed,
			shown,
			groups,
			loadingNetworks,
			toggleCollapsed,
			refresh,
			join,
			open,
		};
	},
});
</script>
