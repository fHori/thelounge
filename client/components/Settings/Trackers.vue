<template>
	<div id="tracker-settings">
		<h1 class="settings-page-title">Trackers</h1>
		<p class="settings-page-intro">
			Trackers give users a "Tracker Profile" link in their context menu. Changes here only
			apply to you.
		</p>

		<SettingCard v-if="serverTrackers.length > 0" title="From the server">
			<template v-for="item in serverTrackers" :key="item.key">
				<TrackerForm
					v-if="isEditing('override', item.host, item.tracker.id)"
					:initial="form!"
					:network-hosts="networkHosts"
					:error="formError"
					@save="save"
					@cancel="cancel"
				/>
				<div v-else class="setting-row">
					<div class="setting-row-text">
						<div class="setting-row-label">
							{{ item.tracker.name }}
							<span class="tracker-network">{{ item.network.name }}</span>
						</div>
						<div v-if="item.entry?.hidden" class="setting-row-description">
							Profile link hidden
						</div>
						<div v-else-if="item.entry?.profileUrl" class="setting-row-description">
							Your link: {{ item.entry.profileUrl }}
						</div>
						<div v-else-if="item.tracker.profileUrl" class="setting-row-description">
							{{ item.tracker.profileUrl }}
						</div>
						<div v-else class="setting-row-description">No profile link</div>
					</div>
					<div class="ui-row-actions tracker-row-btns">
						<button type="button" class="btn btn-small" @click="editOverride(item)">
							Change link
						</button>
						<button
							v-if="item.entry"
							type="button"
							class="btn btn-small"
							@click="removeEntry(item.entry)"
						>
							Reset
						</button>
						<button v-else type="button" class="btn btn-small" @click="hide(item)">
							Hide
						</button>
					</div>
				</div>
			</template>
		</SettingCard>

		<SettingCard title="Your trackers">
			<div v-if="ownTrackers.length === 0" class="setting-section-intro">
				You have not added any trackers.
			</div>
			<template v-for="entry in ownTrackers" :key="entry.network + entry.id">
				<TrackerForm
					v-if="isEditing('edit', entry.network, entry.id)"
					:initial="form!"
					:network-hosts="networkHosts"
					:error="formError"
					@save="save"
					@cancel="cancel"
				/>
				<div v-else class="setting-row">
					<div class="setting-row-text">
						<div class="setting-row-label">
							{{ entry.name ?? entry.id }}
							<span class="tracker-network">
								{{ networkLabel(entry.network) }}
								<template v-if="entry.channels">
									· {{ entry.channels.join(", ") }}</template
								>
							</span>
						</div>
						<div v-if="entry.hidden" class="setting-row-description">
							Hides the server's profile link
						</div>
						<div v-else-if="entry.profileUrl" class="setting-row-description">
							{{ entry.profileUrl }}
						</div>
						<div v-else class="setting-row-description error">
							No usable profile address
						</div>
					</div>
					<div class="ui-row-actions tracker-row-btns">
						<button
							v-if="!entry.hidden"
							type="button"
							class="btn btn-small"
							@click="editOwn(entry)"
						>
							Edit
						</button>
						<button type="button" class="btn btn-small" @click="removeEntry(entry)">
							Remove
						</button>
					</div>
				</div>
			</template>
			<TrackerForm
				v-if="form?.mode === 'new'"
				:initial="form"
				:network-hosts="networkHosts"
				:error="formError"
				@save="save"
				@cancel="cancel"
			/>
			<div v-else class="setting-action-row">
				<button
					type="button"
					class="btn btn-small"
					:disabled="networkHosts.length === 0"
					@click="addNew"
				>
					Add a tracker
				</button>
			</div>
		</SettingCard>
		<ThemeSlot name="settings.trackers" />
	</div>
</template>

<style>
#tracker-settings .tracker-network {
	font-weight: 400;
	color: var(--ui-text-muted);
	margin-left: 6px;
}

#tracker-settings .setting-row-description {
	overflow-wrap: break-word;
	word-break: break-word;
}

#tracker-settings .tracker-row-btns {
	gap: 6px;
}

#tracker-settings .tracker-form {
	padding: var(--space-1) 0 14px;
}

#tracker-settings .tracker-form .setting-row-text {
	display: block;
	padding-top: 10px;
}

#tracker-settings .tracker-form .input {
	width: 100%;
	margin: 6px 0 0;
}

#tracker-settings .tracker-form-btns {
	margin-top: 14px;
}

@media screen and (width <= 480px) {
	#tracker-settings .setting-row {
		flex-direction: column;
		gap: var(--space-2);
	}
}
</style>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {useStore} from "../../js/store";
import SettingCard from "./SettingCard.vue";
import ThemeSlot from "../ThemeSlot.vue";
import TrackerForm, {type TrackerForm as Form} from "./TrackerForm.vue";
import type {ClientNetwork} from "../../js/types";
import type {TrackerInfo} from "../../../shared/types/network";
import {
	isUsableProfileUrl,
	parseUserTracker,
	parseUserTrackers,
	serializeUserTrackers,
	type UserTracker,
	userTrackerLimits,
	userTrackersSetting,
} from "../../../shared/trackers";

type ServerTrackerItem = {
	key: string;
	network: ClientNetwork;
	host: string;
	tracker: TrackerInfo;
	entry?: UserTracker;
};

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isEntry = (entry: UserTracker, network: string, id: string) =>
	entry.network === network.toLowerCase() && sameId(entry.id, id);

export default defineComponent({
	name: "TrackerSettings",
	components: {
		SettingCard,
		ThemeSlot,
		TrackerForm,
	},
	setup() {
		const store = useStore();
		const form = ref<Form | null>(null);
		const formError = ref("");

		const entries = computed(() => parseUserTrackers(store.state.settings.userTrackers));

		// The user's networks by tracker key (which stands for the IRC server
		// host, see trackerKey); several networks can share one. `host` below
		// is always such a key, never a hostname.
		const networkHosts = computed(() => {
			const hosts = new Map<string, {host: string; label: string}>();

			for (const network of store.state.networks) {
				const host = network.trackerKey;

				if (host && !hosts.has(host)) {
					hosts.set(host, {host, label: network.name});
				}
			}

			return Array.from(hosts.values());
		});

		const serverTrackers = computed(() => {
			const items: ServerTrackerItem[] = [];
			const seen = new Set<string>();

			for (const network of store.state.networks) {
				const host = network.trackerKey;

				if (!host) {
					continue;
				}

				for (const tracker of network.trackers ?? []) {
					const key = `${host}\n${tracker.id.toLowerCase()}`;

					if (seen.has(key)) {
						continue;
					}

					seen.add(key);
					items.push({
						key,
						network,
						host,
						tracker,
						entry: entries.value.find((e) => isEntry(e, host, tracker.id)),
					});
				}
			}

			return items;
		});

		// Entries that aren't about one of the server's trackers shown above
		const ownTrackers = computed(() =>
			entries.value.filter((e) => !serverTrackers.value.some((item) => item.entry === e))
		);

		// Whether the form is open for this row, so it shows in the row's place
		const isEditing = (mode: Form["mode"], network: string, id: string) =>
			form.value?.mode === mode &&
			form.value.network === network &&
			sameId(form.value.id, id);

		const cancel = () => {
			form.value = null;
			formError.value = "";
		};

		const networkLabel = (host: string) =>
			networkHosts.value.find((h) => h.host === host)?.label ?? "A network you are not on";

		const saveEntries = (list: UserTracker[]) => {
			const value = serializeUserTrackers(list);

			if (value.length > userTrackerLimits.storedLength) {
				formError.value = "That is more than can be stored, remove some trackers first.";
				return false;
			}

			void store.dispatch("settings/update", {
				name: userTrackersSetting,
				value,
				sync: true,
			});
			return true;
		};

		const withoutEntry = (network: string, id: string) =>
			entries.value.filter((e) => !isEntry(e, network, id));

		const removeEntry = (entry: UserTracker) => {
			saveEntries(withoutEntry(entry.network, entry.id));
		};

		const hide = (item: ServerTrackerItem) => {
			saveEntries([
				...withoutEntry(item.host, item.tracker.id),
				{id: item.tracker.id, network: item.host, hidden: true},
			]);
		};

		const blankForm = {channels: "", profileUrl: "", userHost: ""};

		const addNew = () => {
			formError.value = "";
			form.value = {
				...blankForm,
				mode: "new",
				id: `user-${Date.now().toString(36)}`,
				name: "",
				network: networkHosts.value.length === 1 ? networkHosts.value[0].host : "",
			};
		};

		const editOwn = (entry: UserTracker) => {
			formError.value = "";
			form.value = {
				mode: "edit",
				original: {network: entry.network, id: entry.id},
				id: entry.id,
				name: entry.name ?? "",
				network: entry.network,
				channels: entry.channels?.join(", ") ?? "",
				profileUrl: entry.profileUrl ?? "",
				userHost: entry.userHost ?? "",
			};
		};

		const editOverride = (item: ServerTrackerItem) => {
			const current = item.entry?.hidden ? undefined : item.entry;
			formError.value = "";
			form.value = {
				...blankForm,
				mode: "override",
				original: item.entry ? {network: item.host, id: item.tracker.id} : undefined,
				id: item.tracker.id,
				name: item.tracker.name,
				network: item.host,
				profileUrl: current?.profileUrl ?? item.tracker.profileUrl ?? "",
				userHost: current?.userHost ?? item.tracker.userHost ?? "",
			};
		};

		const save = (f: Form) => {
			const profileUrl = f.profileUrl.trim();

			if (f.mode !== "override" && !f.name.trim()) {
				formError.value = "Give the tracker a name.";
				return;
			}

			if (!f.network) {
				formError.value = "Choose the network the tracker is on.";
				return;
			}

			// The same check the server makes for the trackers in its config
			if (!isUsableProfileUrl(profileUrl) || profileUrl.length > userTrackerLimits.url) {
				formError.value =
					"The profile address has to start with http:// or https:// and contain {nick} or {ident}.";
				return;
			}

			const entry = parseUserTracker({
				id: f.id,
				network: f.network,
				name: f.mode === "override" ? undefined : f.name,
				channels:
					f.mode === "override"
						? undefined
						: f.channels.split(/[\s,]+/).filter((c) => c !== ""),
				profileUrl,
				userHost: f.userHost,
			});

			if (!entry?.profileUrl) {
				formError.value = "Some of the fields are too long.";
				return;
			}

			const {original} = f;
			// An edited entry keeps its place in the list, new ones go last
			const at = original
				? entries.value.findIndex((e) => isEntry(e, original.network, original.id))
				: -1;

			// Moving a tracker to a host where the same id is in use replaces it
			const list = entries.value.map((e, i) =>
				i === at || isEntry(e, entry.network, entry.id) ? null : e
			);

			if (list.filter(Boolean).length >= userTrackerLimits.entries) {
				formError.value = `You can have at most ${userTrackerLimits.entries} entries.`;
				return;
			}

			if (at === -1) {
				list.push(entry);
			} else {
				list[at] = entry;
			}

			if (saveEntries(list.filter((e): e is UserTracker => e !== null))) {
				form.value = null;
			}
		};

		return {
			form,
			formError,
			networkHosts,
			serverTrackers,
			ownTrackers,
			isEditing,
			cancel,
			networkLabel,
			removeEntry,
			hide,
			addNew,
			editOwn,
			editOverride,
			save,
		};
	},
});
</script>
